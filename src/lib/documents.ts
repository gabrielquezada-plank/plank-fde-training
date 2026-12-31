import { generateText, type LanguageModel, Output } from "ai";
import { io } from "next/cache";
import { z } from "zod";

import { changesIn } from "@/lib/docx";
import { customer } from "@/lib/customer";
import { query } from "@/lib/db";
import { applyRules } from "@/lib/rules";
import { fromDocument, upsertContact } from "@/lib/unified";
import {
  type Contract,
  type Email,
  type Invoice,
  type JobPosting,
  KINDS,
  type Kind,
  type Letter,
  schemas,
} from "@/lib/document-model";
import {
  content,
  extract,
  type Extraction,
  type Given,
  type Path,
  PATHS,
  route,
  type Source,
} from "@/lib/extract";
import type { Usage } from "@/lib/providers";
import {
  MAX_DETAILS_LENGTH,
  MAX_TITLE_LENGTH,
  type WorkRequest,
} from "@/lib/request-model";
import { createRequest, deleteRequest, RequestInput } from "@/lib/requests";
import type { WebOptions } from "@/lib/tools/web";

/**
 * Documents that file their own requests. A cheap first pass names the kind
 * (the routing step of progressive extraction), the kind picks the schema for
 * the full pass, and the record becomes a request for the right team. The
 * record stays on the request with the fields to check marked.
 */

export const Classification = z.object({
  kind: z
    .enum(KINDS)
    .describe(
      "What the document is. invoice: a bill or a receipt asking for or confirming payment for goods or services, with amounts. email: an email message, with From and To lines or a greeting and sign-off sent by email. letter: a posted letter, or a form filled in by hand or on screen (sign-in sheets, request forms, applications), even one about a contract. job: a job posting or vacancy advertising a position. contract: an agreement between named parties that sets out what each must do, with terms such as its dates, termination or governing law, whether signed or still a draft.",
    ),
});

export async function classify(
  source: Source,
  model: LanguageModel,
  web: WebOptions = {},
  maxRetries?: number,
): Promise<{ kind: Kind; usage: Usage }> {
  const result = await generateText({
    model,
    maxRetries,
    system:
      "You sort incoming documents. Name the kind of the document the user sends, by its form and purpose.",
    messages: [{ role: "user", content: await content(source, web) }],
    output: Output.object({ schema: Classification }),
  });
  return { kind: result.output.kind, usage: usageOf(result.usage) };
}

const usageOf = (spent: { inputTokens?: number; outputTokens?: number }) => ({
  inputTokens: spent.inputTokens ?? 0,
  outputTokens: spent.outputTokens ?? 0,
});

/** A record with its kind, so each branch of toRequest sees its own type. */
export type ExtractedDocument =
  | { type: "invoice"; data: Invoice }
  | { type: "email"; data: Email }
  | { type: "letter"; data: Letter }
  | { type: "job"; data: JobPosting }
  | { type: "contract"; data: Contract };

const amount = (value: number) =>
  value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

/** "label: value" lines, leaving out what the document didn't give. */
const lines = (...entries: [string, string | number | null | undefined][]) =>
  entries
    .filter(
      ([, value]) => value !== null && value !== undefined && value !== "",
    )
    .map(([label, value]) => `${label}: ${value}`)
    .join("\n");

const list = (title: string, items: string[]) =>
  items.length ? `\n\n${title}:\n${items.map((i) => `- ${i}`).join("\n")}` : "";

const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;

/**
 * The request a document files, to the team the customer's filing rules
 * name for its kind (and an email's intent), with an email's urgency as the
 * priority. Title and details are cut to their limits, so filing
 * never fails on length.
 */
export function toRequest(document: ExtractedDocument): RequestInput {
  const request = (() => {
    switch (document.type) {
      case "invoice": {
        const { data } = document;
        const total = `${data.currency} ${amount(data.total)}`;
        return {
          title: `Pay ${data.vendor.name} invoice ${data.number}, ${total}`,
          details:
            lines(
              ["Vendor", data.vendor.name],
              ["Invoice", data.number],
              ["Issued", data.issued],
              ["Due", data.due],
              ["Total", total],
              ["Terms", data.terms],
            ) +
            list(
              "Lines",
              data.lines.map(
                (line) =>
                  `${line.description}: ${data.currency} ${amount(line.amount)}`,
              ),
            ),
          team: customer.filing.kinds.invoice,
          priority: "normal" as const,
        };
      }
      case "email": {
        const { data } = document;
        const intent = data.intent[0].toUpperCase() + data.intent.slice(1);
        return {
          title: `${intent}: ${data.subject ?? `email from ${data.from}`}`,
          details:
            lines(
              ["From", data.from],
              ["To", data.to.join(", ")],
              ["Subject", data.subject],
              ["Intent", data.intent],
              ["Urgency", data.urgency],
            ) + list("Asks for", data.actions),
          team:
            customer.filing.intents[data.intent] ?? customer.filing.kinds.email,
          priority: data.urgency,
        };
      }
      case "letter": {
        const { data } = document;
        return {
          title: data.subject ?? `Letter from ${data.from}`,
          details:
            [
              lines(["From", data.from], ["To", data.to], ["Date", data.date]),
              data.summary,
              data.requested ? `Asks for: ${data.requested}` : "",
            ]
              .filter(Boolean)
              .join("\n\n") +
            list(
              "Fields",
              data.fields.map((f) => `${f.label}: ${f.value || "(blank)"}`),
            ),
          team: customer.filing.kinds.letter,
          priority: "normal" as const,
        };
      }
      case "job": {
        const { data } = document;
        const pay = data.salary
          ? `${data.salary.currency} ${[data.salary.min, data.salary.max]
              .filter((v) => v !== null)
              .map((v) => v!.toLocaleString("en-US"))
              .filter((v, i, all) => all.indexOf(v) === i)
              .join("–")} per ${data.salary.period}`
          : null;
        return {
          title: `Job posting: ${data.title} at ${data.company}`,
          details:
            lines(
              ["Company", data.company],
              ["Location", data.location],
              ["Workplace", data.workplace],
              ["Pay", pay],
            ) +
            list("Requirements", data.requirements) +
            list("Responsibilities", data.responsibilities),
          team: customer.filing.kinds.job,
          priority: "normal" as const,
        };
      }
      case "contract": {
        const { data } = document;
        return {
          title: `Review contract: ${data.title}`,
          details:
            lines(
              [
                "Parties",
                data.parties
                  .map(({ name, role }) => (role ? `${name} (${role})` : name))
                  .join(", "),
              ],
              ["Starts", data.effective],
              ["Ends", data.ends],
              ["Renewal", data.renewal],
              ["Notice to end it", data.termination.notice],
              ["Governing law", data.law],
            ) +
            list(
              "Changes",
              data.changes.map(({ type, text }) => `${type}: ${text}`),
            ) +
            list(
              "Obligations",
              data.obligations.map(({ party, duty }) => `${party}: ${duty}`),
            ),
          team: customer.filing.kinds.contract,
          priority: "normal" as const,
        };
      }
    }
  })();
  return {
    ...request,
    title: clip(request.title.trim(), MAX_TITLE_LENGTH),
    details: clip(request.details.trim(), MAX_DETAILS_LENGTH),
  };
}

export const StoredDocument = z
  .object({
    id: z.uuid(),
    requestId: z.uuid(),
    type: z.enum(KINDS),
    name: z.string(),
    // jsonb: both drivers return it parsed, so this checks its shape only.
    data: z.record(z.string(), z.unknown()),
    confidence: z.record(z.string(), z.number()),
    review: z.array(z.string()),
    /** Null for text, a web page, and a document filed before paths. */
    path: z.enum(PATHS).nullable(),
    createdAt: z
      .union([z.iso.datetime(), z.date()])
      .transform((value) =>
        typeof value === "string" ? value : value.toISOString(),
      ),
  })
  // jsonb keeps an object's keys in its own order (shortest first), not the
  // order they were written. Parsing the record with its kind's schema puts
  // them back in the schema's order, nested objects included, so the page
  // lists them as the document does. A record that no longer fits is kept.
  .transform((document) => {
    const ordered = schemas[document.type].safeParse(document.data);
    return ordered.success
      ? { ...document, data: ordered.data as Record<string, unknown> }
      : document;
  });
export type StoredDocument = z.output<typeof StoredDocument>;

const COLUMNS = `id, request_id as "requestId", type, name, data, confidence,
  review, path, created_at as "createdAt"`;

/**
 * Keeps a document's record on its request, and its sender as a contact. The jsonb values go in as JSON
 * text cast through text, as saveReport does: postgres.js encodes a value
 * bound to a jsonb parameter itself, so text bound straight to jsonb would be
 * stored as one JSON string.
 */
export async function saveDocument(input: {
  requestId: string;
  type: Kind;
  name: string;
  data: unknown;
  confidence: Record<string, number>;
  review: string[];
  path: Path | null;
}): Promise<StoredDocument> {
  const rows = await query(
    `insert into documents (request_id, type, name, data, confidence, review, path)
     values ($1, $2, $3, $4::text::jsonb, $5::text::jsonb, $6::text::jsonb, $7)
     returning ${COLUMNS}`,
    [
      input.requestId,
      input.type,
      input.name,
      JSON.stringify(input.data),
      JSON.stringify(input.confidence),
      JSON.stringify(input.review),
      input.path,
    ],
  );
  const document = StoredDocument.parse(rows[0]);
  // The sender becomes a contact, or fills in the one already seen.
  const contact = fromDocument(document);
  if (contact) await upsertContact(contact);
  return document;
}

/**
 * The fields a person should check: the extraction's doubtful ones, then
 * those an invoice rule flagged, such as a total over the finance lead's
 * threshold. A flagged document waits in the inbox like a doubtful one.
 */
export function toReview(
  kind: Kind,
  data: unknown,
  review: string[],
): string[] {
  if (kind !== "invoice") return review;
  const { flags } = applyRules("invoice", data as object);
  return [...review, ...flags.filter((field) => !review.includes(field))];
}

/** Every document, oldest first: the sync maps each sender to a contact. */
export async function everyDocument(): Promise<StoredDocument[]> {
  const rows = await query(
    `select ${COLUMNS} from documents order by created_at, id`,
  );
  return rows.map((row) => StoredDocument.parse(row));
}

/** A request's documents, newest first; none for an id that isn't a UUID. */
export async function listDocuments(
  requestId: string,
): Promise<StoredDocument[]> {
  await io();
  if (!z.uuid().safeParse(requestId).success) return [];
  const rows = await query(
    `select ${COLUMNS} from documents where request_id = $1
     order by created_at desc, id`,
    [requestId],
  );
  return rows.map((row) => StoredDocument.parse(row));
}

/**
 * Reads a document into its kind's record, with the fields to check. A Word
 * contract's changes are exact in its text, so they come from there: a
 * deletion the model missed can't go unnoticed.
 */
export async function read(
  source: Source,
  kind: Kind,
  model: LanguageModel,
  web: WebOptions = {},
  maxRetries?: number,
): Promise<Extraction<Record<string, unknown>>> {
  const { data, confidence, review, ...rest } = await extract(
    source,
    schemas[kind],
    model,
    { web, maxRetries },
  );
  if (kind === "contract" && source.kind === "word") {
    return {
      ...rest,
      data: { ...data, changes: changesIn(source.text) },
      confidence: { ...confidence, changes: 1 },
      review: review.filter((field) => field !== "changes"),
    };
  }
  return { ...rest, data, confidence, review: toReview(kind, data, review) };
}

export type Ingested = {
  request: WorkRequest;
  document: StoredDocument;
  usage: Usage;
};

/**
 * Files a document: choose how to send it, classify it, extract it with its kind's schema, create
 * the request it describes, and keep the record on it. 2 model calls, more
 * if an extraction is retried.
 */
export async function ingest(
  given: Given,
  name: string,
  model: LanguageModel,
  web: WebOptions = {},
): Promise<Ingested> {
  const { source, path } = await route(given);
  const classified = await classify(source, model, web);
  const extraction = await read(source, classified.kind, model, web);
  const input = RequestInput.parse(
    toRequest({
      type: classified.kind,
      data: extraction.data,
    } as unknown as ExtractedDocument),
  );
  const request = await createRequest(input, "document");
  let document: StoredDocument;
  try {
    document = await saveDocument({
      requestId: request.id,
      type: classified.kind,
      name: clip(name.trim() || "document", 200),
      data: extraction.data,
      confidence: extraction.confidence,
      review: extraction.review,
      path,
    });
  } catch (error) {
    // Filing is all or nothing: the caller sees a failure, so a request left
    // without its record would be filed again on a retry.
    await deleteRequest(request.id).catch(() => {});
    throw error;
  }
  return {
    request,
    document,
    usage: {
      inputTokens: classified.usage.inputTokens + extraction.usage.inputTokens,
      outputTokens:
        classified.usage.outputTokens + extraction.usage.outputTokens,
    },
  };
}
