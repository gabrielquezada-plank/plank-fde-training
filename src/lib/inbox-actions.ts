"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { inngest } from "@/inngest/client";
import {
  documentReceived,
  documentReviewed,
  remindersRequested,
} from "@/inngest/events";
import { requireUser } from "@/lib/auth";
import { MAX_FILE_BYTES } from "@/lib/extract";
import { checkUpload } from "@/lib/files";
import { discard, getItem, receive, updateItem } from "@/lib/inbox";
import { hit, TOO_MANY_REQUESTS, userKey } from "@/lib/rate-limit";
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
  const user = await requireUser("agent");
  const files = formData
    .getAll("documents")
    .filter((file): file is File => file instanceof File && file.size > 0);
  if (files.length === 0) return { error: "Choose the documents to upload." };
  if (files.length > MAX_FILES) {
    return { error: `Upload at most ${MAX_FILES} documents at a time.` };
  }
  // Checked before a byte is read.
  for (const file of files) {
    if (file.size > MAX_FILE_BYTES) {
      return { error: `${file.name}: documents can be at most 10 MB.` };
    }
  }

  const uploader = (await visitorId()) ?? "uploader";
  const documents: Parameters<typeof receive>[0][] = [];
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const checked = checkUpload(bytes);
    if ("problem" in checked) {
      return { error: `${file.name} ${checked.problem}.` };
    }
    const { mediaType } = checked;
    const name = file.name.trim().slice(0, 200) || "document";
    documents.push({ name, mediaType, bytes, uploader });
  }

  // Each document is 2 paid model calls, so each counts against the limit.
  const hits = await Promise.all(files.map(() => hit(userKey(user))));
  if (hits.some((result) => !result.allowed)) {
    return { error: TOO_MANY_REQUESTS };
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
  await requireUser("agent");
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
  await requireUser("agent");
  try {
    await inngest.send(remindersRequested.create({ by: "admin inbox" }));
  } catch (error) {
    console.error("runReminders:", error);
    return { error: ENGINE_DOWN };
  }
  refresh();
  return {};
}
