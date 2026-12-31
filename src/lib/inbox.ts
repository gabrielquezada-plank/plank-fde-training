import { io } from "next/cache";
import { z } from "zod";

import { inngest } from "@/inngest/client";
import { documentReceived } from "@/inngest/events";
import { query } from "@/lib/db";
import { KINDS, type Kind } from "@/lib/document-model";
import { UPLOAD_TYPES } from "@/lib/files";
import { logError, redact } from "@/lib/redact";

/**
 * The inbox: documents on their way to becoming requests, one row per run of
 * the approval workflow. Each step writes its outcome here, so a page shows
 * where every document is without asking the engine.
 */

export const INBOX_STATUSES = [
  "received",
  "extracted",
  "awaiting_review",
  "stored",
  "rejected",
  "expired",
  "failed",
] as const;
export type InboxStatus = (typeof INBOX_STATUSES)[number];

/** What a row holds: a file, plain text, or the address of a page to read. */
export const INBOX_TYPES = [
  ...UPLOAD_TYPES,
  "text/plain",
  "text/uri-list",
] as const;
export type InboxType = (typeof INBOX_TYPES)[number];

const timestamp = z
  .union([z.iso.datetime(), z.date()])
  .transform((value) =>
    typeof value === "string" ? value : value.toISOString(),
  );

/** A row without its bytes, which only the steps that read the file load. */
export const InboxItem = z.object({
  id: z.uuid(),
  name: z.string(),
  mediaType: z.enum(INBOX_TYPES),
  uploader: z.string(),
  status: z.enum(INBOX_STATUSES),
  kind: z.enum(KINDS).nullable(),
  // jsonb: both drivers return it parsed, so this checks its shape only.
  data: z.record(z.string(), z.unknown()).nullable(),
  confidence: z.record(z.string(), z.number()).nullable(),
  review: z.array(z.string()).nullable(),
  requestId: z.uuid().nullable(),
  error: z.string().nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type InboxItem = z.output<typeof InboxItem>;

const COLUMNS = `id, name, media_type as "mediaType", uploader, status, kind,
  data, confidence, review, request_id as "requestId", error,
  created_at as "createdAt", updated_at as "updatedAt"`;

const isId = (id: string) => z.uuid().safeParse(id).success;

/** Keeps a document in the inbox, at received. */
export async function receive(input: {
  name: string;
  mediaType: InboxType;
  bytes: Uint8Array;
  uploader: string;
}): Promise<InboxItem> {
  // Both drivers bind a Uint8Array cast to bytea as the bytes themselves.
  const rows = await query(
    `insert into inbox (name, media_type, bytes, uploader)
     values ($1, $2, $3::bytea, $4)
     returning ${COLUMNS}`,
    [input.name, input.mediaType, input.bytes, input.uploader],
  );
  return InboxItem.parse(rows[0]);
}

/** A row whose run may never have started: the send failed. */
const NOT_STARTED =
  "The workflow engine didn't confirm it took this document. Send it again.";

/**
 * Starts an approval run for each document, with one send, so the runs go in
 * parallel. False when the engine couldn't be reached. It may have taken the
 * events even though the call failed, so the rows stay: a run that started
 * still finds its document and moves its row on. Each is marked failed, so
 * none sits at received with no run behind it.
 */
export async function start(ids: string[], uploader: string): Promise<boolean> {
  try {
    await inngest.send(
      ids.map((id) => documentReceived.create({ id, uploader })),
    );
    return true;
  } catch (error) {
    logError("Could not start the documents:", error);
    await Promise.all(
      ids.map((id) => updateItem(id, { status: "failed", error: NOT_STARTED })),
    ).catch(() => {});
    return false;
  }
}

export type InboxFile = {
  name: string;
  mediaType: InboxType;
  bytes: Uint8Array;
};

/**
 * A document's file, for the steps that send it to the model. There is none
 * once retention cleared it, which it does only after the run has ended.
 */
export async function fileOf(id: string): Promise<InboxFile | undefined> {
  if (!isId(id)) return undefined;
  const rows = await query<InboxFile>(
    `select name, media_type as "mediaType", bytes from inbox
     where id = $1 and bytes is not null`,
    [id],
  );
  if (!rows[0]) return undefined;
  // postgres.js returns a Buffer and PGlite a Uint8Array: hand on plain bytes.
  return { ...rows[0], bytes: new Uint8Array(rows[0].bytes) };
}

/**
 * Keeps a page's text in place of its address, so every step after the first
 * read sees the same page.
 */
export async function keepPage(id: string, text: string): Promise<void> {
  await query(
    `update inbox set media_type = 'text/plain', bytes = $2::bytea
     where id = $1 and media_type = 'text/uri-list'`,
    [id, new TextEncoder().encode(text)],
  );
}

export async function getItem(id: string): Promise<InboxItem | undefined> {
  if (!isId(id)) return undefined;
  const rows = await query(`select ${COLUMNS} from inbox where id = $1`, [id]);
  return rows[0] ? InboxItem.parse(rows[0]) : undefined;
}

export type InboxUpdate = Partial<{
  status: InboxStatus;
  kind: Kind;
  data: unknown;
  confidence: Record<string, number>;
  review: string[];
  requestId: string;
  error: string;
}>;

// Each field's column, and its cast. jsonb goes in as JSON text cast through
// text, as saveDocument does, so postgres.js doesn't encode it a second time.
const UPDATE_COLUMNS: Record<keyof InboxUpdate, [string, string]> = {
  status: ["status", ""],
  kind: ["kind", ""],
  data: ["data", "::text::jsonb"],
  confidence: ["confidence", "::text::jsonb"],
  review: ["review", "::text::jsonb"],
  requestId: ["request_id", "::uuid"],
  error: ["error", ""],
};

/** Writes a step's outcome to the row, and the time it changed. */
export async function updateItem(
  id: string,
  update: InboxUpdate,
): Promise<InboxItem | undefined> {
  if (!isId(id)) return undefined;
  const keys = (Object.keys(update) as (keyof InboxUpdate)[]).filter(
    (key) => key in UPDATE_COLUMNS && update[key] !== undefined,
  );
  const sets = keys.map((key, index) => {
    const [column, cast] = UPDATE_COLUMNS[key];
    return `${column} = $${index + 2}${cast}`;
  });
  const values = keys.map((key) =>
    UPDATE_COLUMNS[key][1] === "::text::jsonb"
      ? JSON.stringify(update[key])
      : update[key],
  );
  const rows = await query(
    `update inbox set ${[...sets, "updated_at = now()"].join(", ")}
     where id = $1 returning ${COLUMNS}`,
    [id, ...values],
  );
  return rows[0] ? InboxItem.parse(rows[0]) : undefined;
}

/**
 * Marks a document failed once its run has spent its retries, so it never
 * sits at received. A document already filed stays stored: only a step after
 * filing, such as the uploader's notice, can fail then. The message can quote
 * the document, so it is redacted.
 */
export async function markFailed(id: string, message: string): Promise<void> {
  const item = await getItem(id);
  if (!item || item.status === "stored") return;
  await updateItem(id, { status: "failed", error: redact(message) });
}

/**
 * Puts a failed document back at received, for its run to start again. The
 * time restarts too, so retention doesn't clear the file under it.
 */
export async function reopen(id: string): Promise<void> {
  await query(
    `update inbox set status = 'received', error = null, updated_at = now()
     where id = $1 and status = 'failed' and bytes is not null`,
    [id],
  );
}

/** The newest documents first. */
export async function listInbox(limit = 50): Promise<InboxItem[]> {
  await io();
  const rows = await query(
    `select ${COLUMNS} from inbox order by created_at desc, id limit $1`,
    [limit],
  );
  return rows.map((row) => InboxItem.parse(row));
}

/**
 * Takes documents back out of the inbox, for an upload that failed before
 * any event went out: a row no run will ever move would sit at received.
 */
export async function discard(ids: string[]): Promise<void> {
  const valid = ids.filter(isId);
  if (valid.length === 0) return;
  await query(`delete from inbox where id = any($1::uuid[])`, [valid]);
}

/**
 * Documents that have waited for a reviewer longer than the given hours,
 * oldest first: the morning reminders nudge each one.
 */
export async function waitingSince(hours: number): Promise<InboxItem[]> {
  const rows = await query(
    `select ${COLUMNS} from inbox
     where status = 'awaiting_review'
       and updated_at < now() - $1::double precision * interval '1 hour'
     order by updated_at, id`,
    [hours],
  );
  return rows.map((row) => InboxItem.parse(row));
}

/** How many documents nothing has read yet, that many minutes on. */
export async function unreadSince(minutes: number): Promise<number> {
  const [row] = await query<{ count: number }>(
    `select count(*)::int as count from inbox
     where status = 'received'
       and updated_at < now() - make_interval(mins => $1)`,
    [minutes],
  );
  return row.count;
}
