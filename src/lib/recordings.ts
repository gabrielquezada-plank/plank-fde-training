import { io } from "next/cache";
import { z } from "zod";

import { query } from "@/lib/db";

/**
 * Recordings attached to a request, as WorkBot read them: the frame notes and
 * the timeline. The video is never stored, so later questions are answered
 * from the notes without reading it again.
 */

const Scene = z.object({ at: z.number(), text: z.string() });

export const Recording = z.object({
  id: z.uuid(),
  requestId: z.uuid(),
  name: z.string(),
  seconds: z.number(),
  // jsonb: both drivers return it parsed, so this checks its shape only.
  scenes: z.array(Scene),
  summary: z.string(),
  createdAt: z
    .union([z.iso.datetime(), z.date()])
    .transform((value) =>
      typeof value === "string" ? value : value.toISOString(),
    ),
});
export type Recording = z.output<typeof Recording>;

const COLUMNS = `id, request_id as "requestId", name, seconds, scenes, summary,
  created_at as "createdAt"`;

/**
 * Files a recording's notes on a request. The scenes go in as JSON text cast
 * through text, as saveReport does: postgres.js encodes a value bound to a
 * jsonb parameter itself, so text bound straight to jsonb would be stored as
 * one JSON string.
 */
export async function saveRecording(input: {
  requestId: string;
  name: string;
  seconds: number;
  scenes: z.input<typeof Scene>[];
  summary: string;
}): Promise<Recording> {
  const rows = await query(
    `insert into recordings (request_id, name, seconds, scenes, summary)
     values ($1, $2, $3, $4::text::jsonb, $5)
     returning ${COLUMNS}`,
    [
      input.requestId,
      input.name,
      input.seconds,
      JSON.stringify(input.scenes),
      input.summary,
    ],
  );
  return Recording.parse(rows[0]);
}

const isUuid = (id: string) => z.uuid().safeParse(id).success;

/** A request's recordings, newest first. Runs at request time. */
export async function listRecordings(requestId: string): Promise<Recording[]> {
  await io();
  // An id that isn't a UUID has no recordings, and would fail the query.
  if (!isUuid(requestId)) return [];
  const rows = await query(
    `select ${COLUMNS} from recordings
     where request_id = $1
     order by created_at desc, id desc`,
    [requestId],
  );
  return rows.map((row) => Recording.parse(row));
}

/** One recording, or undefined. Runs at request time. */
export async function getRecording(id: string): Promise<Recording | undefined> {
  await io();
  if (!isUuid(id)) return undefined;
  const rows = await query(`select ${COLUMNS} from recordings where id = $1`, [
    id,
  ]);
  return rows.length ? Recording.parse(rows[0]) : undefined;
}
