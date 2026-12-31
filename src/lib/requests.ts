import { io } from "next/cache";
import { z } from "zod";

import { query } from "@/lib/db";
import { fileRequest, type RequestChannel } from "@/lib/events";
import { sortOf, type RequestFilters } from "@/lib/request-filters";
import { customer } from "@/lib/customer";
import {
  PRIORITIES,
  requestModel,
  RequestStatus,
  STATUSES,
  WorkRequest,
} from "@/lib/request-model";

/**
 * The customer's teams and the request input that checks them, built on the
 * server from the customer's file. Client Components get what they need as
 * props, or compose a RequestDraft and let the API check the team.
 */
export const { TEAMS, TEAM_LABELS, RequestInput } = requestModel(
  customer.teams,
);
export type RequestInput = z.input<typeof RequestInput>;

// The columns every query returns, named the way WorkRequest expects them.
const COLUMNS = `id, title, details, team, priority, status,
  created_at as "createdAt"`;

/** Whether a value is a UUID. Anything else can't be a request id. */
const isId = (id: string) => z.uuid().safeParse(id).success;

const parse = (rows: unknown[]) => rows.map((row) => WorkRequest.parse(row));

/**
 * Validates the input, stores the request with its event, and returns it as
 * stored. channel says how it came in.
 */
export async function createRequest(
  input: RequestInput,
  channel: RequestChannel = "other",
): Promise<WorkRequest> {
  const { title, details, team, priority } = RequestInput.parse(input);
  const rows = await fileRequest(
    `insert into requests (title, details, team, priority)
     values ($1, $2, $3, $4)
     returning ${COLUMNS}`,
    [title, details, team, priority],
    channel,
  );
  return parse(rows)[0];
}

/** Every request, newest first. Runs at request time, never in the static shell. */
export async function listRequests(
  filters: RequestFilters = {},
): Promise<WorkRequest[]> {
  await io();
  const params: unknown[] = [];
  const param = (value: unknown) => `$${params.push(value)}`;

  const where: string[] = [];
  if (filters.team) where.push(`team = ${param(filters.team)}`);
  if (filters.status) where.push(`status = ${param(filters.status)}`);
  if (filters.q) {
    const term = param(`%${escapeLike(filters.q)}%`);
    where.push(
      `(title ilike ${term} escape '\\' or details ilike ${term} escape '\\')`,
    );
  }

  // Sort by an expression from this fixed map, never by the URL's text.
  // Priority and status sort by their order in the model, not alphabetically.
  const { column, dir } = sortOf(filters);
  const order = {
    title: () => "lower(title)",
    team: () => "team",
    priority: () =>
      `array_position(${param([...PRIORITIES])}::text[], priority)`,
    status: () => `array_position(${param([...STATUSES])}::text[], status)`,
    created: () => "created_at",
  }[column]();
  const direction = dir === "asc" ? "asc" : "desc";

  return parse(
    await query(
      `select ${COLUMNS} from requests
       ${where.length ? `where ${where.join(" and ")}` : ""}
       order by ${
         column === "created"
           ? `created_at ${direction}, seq ${direction}`
           : `${order} ${direction}, created_at desc, seq desc`
       }`,
      params,
    ),
  );
}

/** Escapes LIKE's wildcards, so a typed % or _ matches itself. */
function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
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

/**
 * Deletes a request for good. Returns the deleted request, or undefined when
 * no request has that id; an id that isn't a UUID is refused before the
 * query runs.
 */
export async function deleteRequest(
  id: string,
): Promise<WorkRequest | undefined> {
  if (!isId(id)) return undefined;
  const rows = await query(
    `delete from requests where id = $1 returning ${COLUMNS}`,
    [id],
  );
  return parse(rows)[0];
}

/**
 * Requests not done yet, filed more than the given days ago, oldest first:
 * the morning reminders check in with each one's team.
 */
export async function staleRequests(days: number): Promise<WorkRequest[]> {
  return parse(
    await query(
      `select ${COLUMNS} from requests
       where status <> 'done'
         and created_at < now() - $1::double precision * interval '1 day'
       order by created_at, seq`,
      [days],
    ),
  );
}

/** Every request, oldest first: the sync maps each into the tickets. */
export async function everyRequest(): Promise<WorkRequest[]> {
  return parse(
    await query(`select ${COLUMNS} from requests order by created_at, seq`),
  );
}

type Counts<K extends string> = Record<K, number>;

export type RequestSummary = {
  total: number;
  byStatus: Counts<(typeof STATUSES)[number]>;
  byTeam: Counts<(typeof TEAMS)[number]>;
  byPriority: Counts<(typeof PRIORITIES)[number]>;
  /** The 10 latest requests, newest first. */
  latest: WorkRequest[];
};

const zeros = <K extends string>(keys: readonly K[]) =>
  Object.fromEntries(keys.map((k) => [k, 0])) as Counts<K>;

const GroupRow = z.object({
  status: z.enum(STATUSES).nullable(),
  team: z.enum(TEAMS).nullable(),
  priority: z.enum(PRIORITIES).nullable(),
  n: z.number(),
});

/**
 * The numbers a generated page may show. One grouped query counts every
 * request by status, by team and by priority, plus the total; every value
 * starts at 0, so a team with no requests still shows. Runs at request time.
 */
export async function requestSummary(): Promise<RequestSummary> {
  await io();
  const [groups, latest] = await Promise.all([
    query(
      `select status, team, priority, count(*)::int as n
       from requests
       group by grouping sets ((status), (team), (priority), ())`,
    ),
    query(
      `select ${COLUMNS} from requests
       order by created_at desc, seq desc limit 10`,
    ),
  ]);

  const summary: RequestSummary = {
    total: 0,
    byStatus: zeros(STATUSES),
    byTeam: zeros(TEAMS),
    byPriority: zeros(PRIORITIES),
    latest: parse(latest),
  };
  for (const { status, team, priority, n } of groups.map((row) =>
    GroupRow.parse(row),
  )) {
    if (status) summary.byStatus[status] = n;
    else if (team) summary.byTeam[team] = n;
    else if (priority) summary.byPriority[priority] = n;
    else summary.total = n;
  }
  return summary;
}
