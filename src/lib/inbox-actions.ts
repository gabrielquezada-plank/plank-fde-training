"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";

import { inngest } from "@/inngest/client";
import {
  documentReceived,
  documentReviewed,
  remindersRequested,
} from "@/inngest/events";
import {
  looksLike,
  MAX_FILE_BYTES,
  MEDIA_TYPES,
  type MediaType,
} from "@/lib/extract";
import { discard, getItem, receive, updateItem } from "@/lib/inbox";
import { hit, TOO_MANY_REQUESTS } from "@/lib/rate-limit";
import { visitorId } from "@/lib/visitor";

/** The most files one upload takes. */
const MAX_FILES = 10;

/** What an inbox action returns for its form: an error, or nothing. */
export type InboxState = { error?: string };

/** A row whose run may never have started: the send failed. */
const NOT_STARTED =
  "The workflow engine didn't confirm it took this document. Upload it again.";

/** The engine couldn't be reached, so nothing was started. */
const ENGINE_DOWN =
  "The workflow engine didn't take the documents. Check that it's running (pnpm inngest locally), then upload them again.";

/** The caller, as the rate limit and the uploader's notices know them. */
async function caller(): Promise<{ key: string; uploader: string }> {
  const visitor = await visitorId();
  if (visitor) return { key: `visitor:${visitor}`, uploader: visitor };
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim();
  return { key: `ip:${ip || "unknown"}`, uploader: "uploader" };
}

/**
 * Keeps up to 10 files in the inbox and starts one approval run per file,
 * with one send of all their events, so the runs go in parallel. Returns
 * before any model call. When the send fails, the rows are marked failed,
 * so no upload sits at received with no run behind it.
 */
export async function uploadDocuments(
  _state: InboxState,
  formData: FormData,
): Promise<InboxState> {
  const files = formData
    .getAll("documents")
    .filter((file): file is File => file instanceof File && file.size > 0);
  if (files.length === 0) return { error: "Choose the documents to upload." };
  if (files.length > MAX_FILES) {
    return { error: `Upload at most ${MAX_FILES} documents at a time.` };
  }
  // Checked before a byte is read.
  for (const file of files) {
    if (!MEDIA_TYPES.includes(file.type as MediaType)) {
      return { error: `${file.name}: WorkBot reads PDF, PNG, JPEG and WebP.` };
    }
    if (file.size > MAX_FILE_BYTES) {
      return { error: `${file.name}: documents can be at most 10 MB.` };
    }
  }

  // Each document is 2 paid model calls, so each counts against the limit.
  // Each document is 2 paid model calls, so each counts against the limit.
  const { key, uploader } = await caller();
  const hits = await Promise.all(files.map(() => hit(key)));
  if (hits.some((result) => !result.allowed)) {
    return { error: TOO_MANY_REQUESTS };
  }

  const documents = await Promise.all(
    files.map(async (file) => ({
      name: file.name.trim().slice(0, 200) || "document",
      mediaType: file.type as MediaType,
      bytes: new Uint8Array(await file.arrayBuffer()),
      uploader,
    })),
  );
  const mislabeled = documents.find(
    ({ bytes, mediaType }) => !looksLike(bytes, mediaType),
  );
  if (mislabeled) {
    return { error: `${mislabeled.name} isn't the file its name says it is.` };
  }

  const items = await Promise.allSettled(documents.map(receive));
  const ids = items.flatMap((item) =>
    item.status === "fulfilled" ? [item.value.id] : [],
  );
  const unsaved = items.find((item) => item.status === "rejected");
  if (unsaved) {
    // No event has gone out yet, so the rows that were kept can go.
    console.error("uploadDocuments:", unsaved.reason);
    await discard(ids).catch(() => {});
    return { error: "WorkBot couldn't keep the documents. Upload them again." };
  }

  try {
    await inngest.send(
      ids.map((id) => documentReceived.create({ id, uploader })),
    );
  } catch (error) {
    // The engine may have taken the events even though the call failed, so
    // the rows stay: a run that started still finds its file and moves its
    // row on. Each is marked failed, so none sits at received with no run.
    console.error("uploadDocuments:", error);
    await Promise.all(
      ids.map((id) => updateItem(id, { status: "failed", error: NOT_STARTED })),
    ).catch(() => {});
    return { error: ENGINE_DOWN };
  }
  refresh();
  return {};
}

const Review = z.object({
  id: z.uuid(),
  decision: z.enum(["approve", "reject"]),
});

/**
 * A reviewer's answer for a document paused at review: the event its run is
 * waiting for. An event is an input like any other, so the id and the
 * decision are checked first, and only a document that waits is answered.
 */
export async function review(
  id: unknown,
  decision: unknown,
): Promise<InboxState> {
  const parsed = Review.safeParse({ id, decision });
  if (!parsed.success) return { error: "That isn't a review WorkBot knows." };
  const item = await getItem(parsed.data.id);
  if (item?.status !== "awaiting_review") {
    return { error: "That document isn't waiting for a review." };
  }
  try {
    await inngest.send(documentReviewed.create(parsed.data));
  } catch (error) {
    console.error("review:", error);
    return { error: ENGINE_DOWN };
  }
  refresh();
  return {};
}

/** Runs the reminders now, as the morning schedule would. */
export async function runReminders(): Promise<InboxState> {
  try {
    await inngest.send(remindersRequested.create({ by: "admin inbox" }));
  } catch (error) {
    console.error("runReminders:", error);
    return { error: ENGINE_DOWN };
  }
  refresh();
  return {};
}
