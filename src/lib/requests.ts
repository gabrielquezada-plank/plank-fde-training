import { io } from "next/cache";
import { z } from "zod";

import { query } from "@/lib/db";
import { RequestInput, RequestStatus, WorkRequest } from "@/lib/request-model";

// The columns every query returns, named the way WorkRequest expects them.
const COLUMNS = `id, title, details, team, priority, status,
  created_at as "createdAt"`;

/** Whether a value is a UUID. Anything else can't be a request id. */
const isId = (id: string) => z.uuid().safeParse(id).success;

const parse = (rows: unknown[]) => rows.map((row) => WorkRequest.parse(row));

/** Validates the input, stores the request and returns it as stored. */
export async function createRequest(input: RequestInput): Promise<WorkRequest> {
  const { title, details, team, priority } = RequestInput.parse(input);
  const rows = await query(
    `insert into requests (title, details, team, priority)
     values ($1, $2, $3, $4)
     returning ${COLUMNS}`,
    [title, details, team, priority],
  );
  return parse(rows)[0];
}

/** Every request, newest first. Runs at request time, never in the static shell. */
export async function listRequests(): Promise<WorkRequest[]> {
  await io();
  return parse(
    await query(
      `select ${COLUMNS} from requests order by created_at desc, seq desc`,
    ),
  );
}

/**
 * Whether a request with this id exists. Proxy calls it before rendering.
 * A value that isn't a UUID is not found, without a query.
 */
export async function hasRequest(id: string): Promise<boolean> {
  if (!isId(id)) return false;
  const rows = await query("select 1 from requests where id = $1", [id]);
  return rows.length > 0;
}

/** One request by id, or undefined when there is none. Runs at request time. */
export async function getRequest(id: string): Promise<WorkRequest | undefined> {
  await io();
  if (!isId(id)) return undefined;
  const rows = await query(`select ${COLUMNS} from requests where id = $1`, [
    id,
  ]);
  return parse(rows)[0];
}

/**
 * Sets a request's status. Returns the updated request, or undefined when no
 * request has that id. An invalid status throws before the query runs.
 */
export async function updateRequest(
  id: string,
  status: RequestStatus,
): Promise<WorkRequest | undefined> {
  const next = RequestStatus.parse(status);
  if (!isId(id)) return undefined;
  const rows = await query(
    `update requests set status = $2 where id = $1 returning ${COLUMNS}`,
    [id, next],
  );
  return parse(rows)[0];
}
