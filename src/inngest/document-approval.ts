import { NonRetriableError } from "inngest";

import { inngest } from "@/inngest/client";
import { failFast } from "@/inngest/fail-fast";
import { documentReceived, documentReviewed } from "@/inngest/events";
import { schemas, type Kind } from "@/lib/document-model";
import {
  classify,
  listDocuments,
  read,
  saveDocument,
  toRequest,
} from "@/lib/documents";
import type { ExtractedDocument } from "@/lib/documents";
import { track } from "@/lib/analytics";
import { pageText, route } from "@/lib/extract";
import { keepLetter } from "@/lib/dead-letters";
import { fileOf, getItem, keepPage, markFailed, updateItem } from "@/lib/inbox";
import { notify, REVIEWERS } from "@/lib/notify";
import { createRequest, getRequest, RequestInput } from "@/lib/requests";
import { modelFor } from "@/lib/routing";
import { withTrace } from "@/lib/tracing";

/** How long a doubtful document waits for a reviewer before it expires. */
export const REVIEW_TIMEOUT = "3d";

/** The AI SDK's own: Inngest runs the step again, and 2 layers multiply. */
const NO_RETRIES = 0;

/** Where a reviewer answers: the admin inbox. */
const INBOX_LINK = "/admin/inbox";

/**
 * The document, read from the inbox by each step that sends it to the model,
 * so no step passes the bytes on and a replay finds the same ones. The same
 * bytes always take the same path. A page is fetched once: its address is
 * checked again here, and its text is kept for the steps that follow.
 */
async function sourceOf(id: string): ReturnType<typeof route> {
  const file = await fileOf(id);
  if (!file) throw new NonRetriableError(`No document ${id} in the inbox.`);
  const { bytes, mediaType } = file;
  if (mediaType === "text/uri-list") {
    const text = await pageText(new TextDecoder().decode(bytes));
    await keepPage(id, text);
    return route({ kind: "text", text });
  }
  if (mediaType === "text/plain") {
    return route({ kind: "text", text: new TextDecoder().decode(bytes) });
  }
  return route({ kind: "file", data: bytes, mediaType });
}

/**
 * Puts the record on the filed request, as the Documents section shows it,
 * and marks the row stored. The step may run again after a failure between
 * the 2 writes, so it attaches the record only once.
 */
export async function attach(
  id: string,
  document: Parameters<typeof saveDocument>[0] & { type: Kind },
): Promise<void> {
  const attached = (await listDocuments(document.requestId)).some(
    ({ name }) => name === document.name,
  );
  if (!attached) await saveDocument(document);
  await updateItem(id, {
    status: "stored",
    kind: document.type,
    data: document.data,
    confidence: document.confidence,
    review: document.review,
    requestId: document.requestId,
  });
}

/**
 * A reviewer's corrections merged into the record, checked against the
 * kind's schema. A correction that doesn't fit ends the run: retrying it
 * would fail the same way.
 */
export function corrected(
  kind: Kind,
  data: Record<string, unknown>,
  corrections: Record<string, unknown> = {},
): Record<string, unknown> {
  const merged = schemas[kind].safeParse({ ...data, ...corrections });
  if (!merged.success) {
    throw new NonRetriableError(
      `The corrections don't fit the ${kind}: ${merged.error.issues
        .map((issue) => `${issue.path.join(".") || "record"}: ${issue.message}`)
        .join("; ")}`,
    );
  }
  return merged.data as Record<string, unknown>;
}

/**
 * Day 17's pipeline as a durable workflow: classify, extract, ask a reviewer
 * when a field is doubtful and wait up to 3 days, then file the request,
 * attach the record and tell the uploader. Each model call and each write
 * that must not repeat is a step, so a crash or a deploy resumes at the step
 * it interrupted. Every step writes its outcome to the inbox row.
 */
export const documentApproval = inngest.createFunction(
  {
    id: "document-approval",
    retries: 3,
    triggers: [documentReceived],
    // Steps running at once. A run waiting for a reviewer holds no place.
    concurrency: [{ key: "event.data.uploader", limit: 2 }, { limit: 10 }],
    // The run gave up: keep it, and mark the row, so it never sits at received.
    onFailure: async (failure) => {
      const { id, uploader } = failure.event.data.event.data;
      await keepLetter("document-approval", failure, uploader);
      await markFailed(id, failure.error.message);
    },
  },
  async ({ event, step }) => {
    const { id } = event.data;
    // Reading the row is not a step: it's cheap, and each replay reads it.
    const item = await getItem(id);
    if (!item) throw new NonRetriableError(`No document ${id} in the inbox.`);

    const kind = await step.run("classify", async () => {
      const { source } = await sourceOf(id);
      const { kind } = await withTrace(
        { caller: "workflow", name: "classify" },
        () =>
          failFast(() => classify(source, modelFor("triage"), {}, NO_RETRIES)),
      );
      await updateItem(id, { kind });
      return kind;
    });

    // A step's result is kept as JSON, so this returns the record and its
    // scores, not the row.
    const extraction = await step.run("extract", async () => {
      const { source, path } = await sourceOf(id);
      // Traced inside the step: a step may run on a later request than the
      // one that started the run.
      const extracted = await withTrace(
        { caller: "workflow", name: "extract" },
        () =>
          failFast(() =>
            read(source, kind, modelFor("extract"), {}, NO_RETRIES),
          ),
      );
      const { data, confidence, review } = extracted;
      await updateItem(id, {
        status: "extracted",
        kind,
        data,
        confidence,
        review,
      });
      return {
        data,
        confidence,
        review,
        path,
      };
    });

    let data = extraction.data;
    let review = extraction.review;
    if (review.length > 0) {
      await step.run("ask-for-review", async () => {
        await updateItem(id, {
          status: "awaiting_review",
          kind,
          data: extraction.data,
          confidence: extraction.confidence,
          review,
        });
        await notify(
          REVIEWERS,
          `${item.name}: check ${review.join(", ")}`,
          INBOX_LINK,
        );
      });

      const answer = await step.waitForEvent("review", {
        event: documentReviewed,
        match: "data.id",
        timeout: REVIEW_TIMEOUT,
      });

      if (!answer) {
        await step.run("expire", async () => {
          await updateItem(id, { status: "expired" });
          await notify(
            item.uploader,
            `${item.name} wasn't reviewed within 3 days, so it wasn't filed.`,
          );
        });
        return { status: "expired" as const };
      }
      if (answer.data.decision === "reject") {
        await step.run("reject", async () => {
          await updateItem(id, { status: "rejected" });
          await notify(
            item.uploader,
            `${item.name} was rejected by a reviewer, so it wasn't filed.`,
          );
        });
        return { status: "rejected" as const };
      }
      data = corrected(kind, data, answer.data.corrections);
      // A person checked the doubtful fields, so none is left to check.
      review = [];
    }

    // Returns what the next steps use, not the request with its Date.
    const filed = await step.run("file", async () => {
      // A run sent back may find the request the first one filed.
      const before = (await getItem(id))?.requestId;
      const request =
        (before && (await getRequest(before))) ||
        (await createRequest(
          RequestInput.parse(
            toRequest({ type: kind, data } as ExtractedDocument),
          ),
        ));
      await updateItem(id, { requestId: request.id });
      const { title, team, priority } = request;
      return { id: request.id, title, team, priority };
    });

    await step.run("attach", () =>
      attach(id, {
        requestId: filed.id,
        type: kind,
        name: item.name,
        data,
        confidence: extraction.confidence,
        review,
        // A run that extracted before paths existed kept none.
        path: extraction.path ?? null,
      }),
    );

    await step.run("notify", async () => {
      await notify(
        item.uploader,
        `${item.name} is filed as "${filed.title}" for ${filed.team}.`,
        `/requests/${filed.id}`,
      );
    });

    // A step of its own: counting again must not file or notify again.
    await step.run("count", () =>
      track("request_submitted", {
        requestId: filed.id,
        team: filed.team,
        priority: filed.priority,
        channel: "document",
      }),
    );

    return { status: "stored" as const, requestId: filed.id };
  },
);
