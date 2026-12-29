/**
 * The extraction engine: reads a document into a schema's record, checks it,
 * and scores it. The model returns the record and a confidence for each
 * top-level field. When the output doesn't fit the schema, the engine sends
 * the model its own output and the validation error, and tries again, so
 * the next attempt is a correction rather than a fresh guess. Fields under
 * the threshold are listed for a person to check.
 *
 * The model reads scans and images itself, so there is no OCR step. route()
 * sends a PDF that has a text layer as its text, which costs less than the
 * file. Pasted text and web pages are cut at 20,000 characters. Splitting a
 * PDF past the model's page limit is out of scope.
 */

import { readFile } from "node:fs/promises";

import {
  generateText,
  type LanguageModel,
  type ModelMessage,
  NoObjectGeneratedError,
  Output,
} from "ai";
import { z } from "zod";

import { formatOf, type MediaType } from "@/lib/files";
import { pdfPages, scanned } from "@/lib/pdf";
import type { Usage } from "@/lib/providers";
import { extractText, fetchPage, type WebOptions } from "@/lib/tools/web";

/** Where a document comes from: its text, a public page, or a file. */
export type Source =
  | { kind: "text"; text: string }
  | { kind: "url"; url: string }
  | { kind: "file"; data: Uint8Array; mediaType: MediaType };

/** Text past this many characters is cut. */
export const MAX_TEXT = 20_000;
/** The largest PDF or image sent to the model. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

/** How many tries, and the confidence under which a field is checked. */
export const ATTEMPTS = 3;
export const THRESHOLD = 0.7;

type Part =
  | { type: "text"; text: string }
  | { type: "file"; data: Uint8Array; mediaType: MediaType };

const cut = (text: string) =>
  text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n[cut]` : text;

/** How a file reached the model: as its text, or as the file itself. */
export const PATHS = ["text", "file"] as const;
export type Path = (typeof PATHS)[number];

/**
 * Chooses how a file is sent. A PDF with a text layer goes as its pages'
 * text, which is cheaper and loses the layout. A scan, a PDF with any page
 * that has no text, an image and a PDF
 * whose text can't be read go as the file, and so does one with more text
 * than MAX_TEXT, since the cut would lose its last pages. force sends any
 * file as it is, to compare the 2. Text and web pages have no path.
 */
export async function route(
  source: Source,
  force?: "file",
): Promise<{ source: Source; path: Path | null }> {
  if (source.kind !== "file") return { source, path: null };
  const file = { source, path: "file" as const };
  if (force || source.mediaType !== "application/pdf") return file;
  const pages = await pdfPages(source.data).catch(() => []);
  const text = pages.map((page, i) => `Page ${i + 1}\n${page}`).join("\n\n");
  // A page with no text among typed ones is likely a scan the text would lose.
  const wordless = pages.some((page) => !/[\p{L}\p{N}]/u.test(page));
  if (scanned(pages) || wordless || text.length > MAX_TEXT) return file;
  return { source: { kind: "text", text }, path: "text" };
}

/**
 * Turns a source into message parts. A page is read through Day 14's
 * fetchPage (public addresses only, each redirect checked, 512 KB at most)
 * and goes in as its text; a file goes in as a file part.
 */
export async function content(
  source: Source,
  web: WebOptions = {},
): Promise<Part[]> {
  switch (source.kind) {
    case "text":
      return [{ type: "text", text: cut(source.text) }];
    case "url": {
      const { url, html } = await fetchPage(source.url, web);
      const { title, text } = extractText(html, MAX_TEXT);
      return [
        { type: "text", text: `Page: ${url}\nTitle: ${title}\n\n${text}` },
      ];
    }
    case "file":
      if (source.data.byteLength > MAX_FILE_BYTES) {
        throw new Error("The file is over 10 MB.");
      }
      return [{ type: "file", data: source.data, mediaType: source.mediaType }];
  }
}

/**
 * A source for a path or an address: http(s) is a page; a PDF or an image, by
 * its bytes, is a file; .html is the page's text; anything else is read as
 * text.
 */
export async function fromPath(path: string): Promise<Source> {
  if (/^https?:\/\//i.test(path)) return { kind: "url", url: path };
  const data = new Uint8Array(await readFile(path));
  const format = formatOf(data);
  if (format === "docx" || format === "xlsx") {
    throw new Error(`${path}: WorkBot can't read Word or Excel files yet.`);
  }
  if (format) {
    if (data.length > MAX_FILE_BYTES) throw new Error(`${path} is over 10 MB.`);
    return { kind: "file", data, mediaType: format };
  }
  const text = new TextDecoder().decode(data);
  if (/\.html?$/i.test(path)) {
    const page = extractText(text, MAX_TEXT);
    return { kind: "text", text: `Title: ${page.title}\n\n${page.text}` };
  }
  return { kind: "text", text };
}

export const EXTRACT_PROMPT = `You read a document into a record. Fill in data from the document alone, following each field's description, and never add facts the document doesn't state; use null for what it leaves out.

Then score each top-level field of data, once each, in confidence: 1 when the document states the value plainly, or plainly lacks it and you left it null; lower when you had to infer it, the document is unclear, or more than one value fits; under 0.5 when it's a guess.`;

export type Extraction<T> = {
  data: T;
  /** A 0 to 1 score per top-level field. */
  confidence: Record<string, number>;
  /** The fields under the threshold, or with no score, for a person to check. */
  review: string[];
  attempts: number;
  usage: Usage;
};

/**
 * Reads a source into the schema's record. The schema is wrapped as
 * { data, confidence: [{ field, score }] }: an array, because a record with
 * open keys needs additionalProperties, which structured outputs can't
 * express. Up to `attempts` tries, each after the last output and the reason
 * it didn't fit; then it throws.
 */
export async function extract<S extends z.ZodObject>(
  source: Source,
  schema: S,
  model: LanguageModel,
  {
    attempts = ATTEMPTS,
    threshold = THRESHOLD,
    web,
  }: { attempts?: number; threshold?: number; web?: WebOptions } = {},
): Promise<Extraction<z.infer<S>>> {
  const fields = Object.keys(schema.shape);
  const Wrapped = z.object({
    data: schema,
    confidence: z
      .array(
        z.object({
          field: z.string().describe(`One of: ${fields.join(", ")}.`),
          score: z.number().describe("From 0 to 1."),
        }),
      )
      .describe("One score per top-level field of data."),
  });
  const messages: ModelMessage[] = [
    { role: "user", content: await content(source, web) },
  ];
  const usage: Usage = { inputTokens: 0, outputTokens: 0 };
  const spend = (spent?: { inputTokens?: number; outputTokens?: number }) => {
    usage.inputTokens += spent?.inputTokens ?? 0;
    usage.outputTokens += spent?.outputTokens ?? 0;
  };

  let reason = "";
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const result = await generateText({
        model,
        system: EXTRACT_PROMPT,
        messages,
        output: Output.object({ schema: Wrapped }),
      });
      spend(result.usage);
      // Reading output validates it, so a misfit throws here.
      // TypeScript can't follow the generic schema through the wrapper.
      const { data, confidence: scores } = result.output as {
        data: z.infer<S>;
        confidence: { field: string; score: number }[];
      };
      const confidence = Object.fromEntries(
        scores
          .filter(({ field }) => fields.includes(field))
          .map(({ field, score }) => [field, Math.min(1, Math.max(0, score))]),
      );
      const review = fields.filter(
        (field) => !((confidence[field] ?? 0) >= threshold),
      );
      return { data, confidence, review, attempts: attempt, usage };
    } catch (error) {
      if (!NoObjectGeneratedError.isInstance(error)) throw error;
      spend(error.usage);
      // Zod's issues for a validation miss, the parser's message for bad JSON.
      reason =
        error.cause instanceof Error ? error.cause.message : error.message;
      // The raw output goes back as the model's own message, then the reason,
      // so the next attempt corrects it rather than starting again.
      messages.push(
        { role: "assistant", content: error.text || "(no output)" },
        {
          role: "user",
          content: `That did not match the schema: ${reason}`,
        },
      );
    }
  }
  throw new Error(
    `No record fit the schema after ${attempts} attempt${attempts === 1 ? "" : "s"}: ${reason}`,
  );
}
