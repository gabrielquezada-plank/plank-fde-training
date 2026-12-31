import { io } from "next/cache";
import { after } from "next/server";
import { z } from "zod";

import { inngest } from "@/inngest/client";
import { type Consumer, CONSUMERS, eventsRequested } from "@/inngest/events";
import { capture } from "@/lib/analytics";
import { query, type Row } from "@/lib/db";
import { POSTHOG_KEY } from "@/lib/env";
import { logError, redact } from "@/lib/redact";
import { visitorId } from "@/lib/visitor";

/*
 * Domain events: what happened, for whoever needs to act on it. An event is
 * written in the statement that makes the change, so there is never one
 * without the other. Each consumer then reads them in order from a position
 * of its own, and may see one twice, so acting on it again must be harmless.
 */

/** How a request came in. */
export type RequestChannel =
  "form" | "api" | "requests_api" | "voice" | "document" | "hand_off" | "other";

/**
 * Runs an insert into requests that returns the id, team and priority, and
 * writes its request.created event in the same statement. An insert that
 * files nothing, on a conflict, writes no event.
 */
export async function fileRequest<T extends Row>(
  insert: string,
  params: unknown[],
  channel: RequestChannel,
): Promise<T[]> {
  // Outside a request, such as in a script, there is no cookie to read.
  const visitor = await visitorId().catch(() => undefined);
  const next = params.length + 1;
  const rows = await query<T>(
    `with filed as (${insert}), told as (
       insert into events (topic, version, data)
       select 'request.created', 1, jsonb_build_object('requestId', id,
         'team', team, 'priority', priority,
         'channel', $${next}::text, 'visitor', $${next + 1}::text)
       from filed)
     select * from filed`,
    [...params, channel, visitor ?? null],
  );
  if (rows.length > 0) deliverSoon();
  return rows;
}

/** Asks for a delivery once the response is out. The schedule catches the rest. */
function deliverSoon() {
  try {
    after(() =>
      inngest
        .send(eventsRequested.create({}))
        .catch((error) => logError("Could not ask for a delivery:", error)),
    );
  } catch {
    // Not in a request, so there is nothing to run it after.
  }
}

const DomainEvent = z.object({
  /** Order: the transaction that wrote it, then its id. Both are bigints. */
  tx: z.string(),
  id: z.string(),
  topic: z.string(),
  version: z.number(),
  data: z.unknown(),
  createdAt: z.date(),
});
export type DomainEvent = z.infer<typeof DomainEvent>;
const COLUMNS = `e.tx::text as tx, e.id::text as id, e.topic, e.version, e.data,
  e.created_at as "createdAt"`;

/** Version 1. A field it doesn't know is ignored; a breaking change is a new version. */
const RequestCreated = z.object({
  requestId: z.uuid(),
  team: z.string(),
  priority: z.string(),
  channel: z.string(),
  visitor: z.string().nullable(),
});

/** The service a consumer calls is out: the event waits, whatever it is. */
class Unavailable extends Error {}

/**
 * Tells the team, once for each event: the key on notifications holds that,
 * not a check. A request deleted meanwhile has no row to tell of.
 */
async function notifyTeam({ id, data }: DomainEvent) {
  const { requestId } = RequestCreated.parse(data);
  await query(
    `insert into notifications (recipient, message, link, event)
     select team, 'New ' || priority || '-priority request: "' || title || '".',
       '/requests/' || id, $2::text::bigint
     from requests where id = $1
     on conflict (tenant, event) do nothing`,
    [requestId, id],
  );
}

async function count({ data, createdAt }: DomainEvent) {
  const { visitor, ...properties } = RequestCreated.parse(data);
  if (!POSTHOG_KEY) return;
  const [kept] = await query("select 1 from requests where id = $1", [
    properties.requestId,
  ]);
  if (!kept) return;
  let status: number;
  try {
    ({ status } = await capture(
      "request_submitted",
      visitor,
      properties,
      createdAt,
    ));
  } catch (error) {
    throw new Unavailable("PostHog did not answer", { cause: error });
  }
  if (status < 300) return;
  // Only these 2 say that the event itself is wrong.
  if (status === 400 || status === 413) {
    throw new Error(`PostHog rejected the event: ${status}`);
  }
  throw new Unavailable(`PostHog answered ${status}`);
}

/** What each consumer does with each topic, by version. */
const READERS: Record<
  Consumer,
  Record<string, Record<number, (event: DomainEvent) => Promise<void>>>
> = {
  notifications: { "request.created": { 1: notifyTeam } },
  analytics: { "request.created": { 1: count } },
};

async function read(consumer: Consumer, event: DomainEvent) {
  const versions = READERS[consumer][event.topic];
  // A topic it doesn't follow is none of its business.
  if (!versions) return;
  const reader = versions[event.version];
  if (!reader) {
    throw new Error(
      `No reader for ${event.topic} version ${event.version} in ${consumer}`,
    );
  }
  await reader(event);
}

const BATCH = 100;
/** An event that fails this often is set aside as a dead letter. */
const TRIES = 3;

/**
 * Hands a consumer its next events, in order. Returns "more" when some may be
 * left, "failed" when one failed and is to be tried again, "waiting" when a
 * service is out, and "done" otherwise.
 *
 * It reads only events from transactions older than every one still running.
 * Ids are given out before a commit, so an event can appear behind one that
 * was already read; a transaction that has ended can add nothing more.
 */
export async function deliver(
  consumer: Consumer,
): Promise<"more" | "failed" | "waiting" | "done"> {
  const rows = await query(
    `select ${COLUMNS} from events e
     left join event_offsets o on o.consumer = $1
     where e.tx < pg_snapshot_xmin(pg_current_snapshot())
       and (o.consumer is null or (e.tx, e.id) > (o.tx, o.id))
     order by e.tx, e.id limit ${BATCH}`,
    [consumer],
  );
  for (const row of rows) {
    const event = DomainEvent.parse(row);
    try {
      await read(consumer, event);
    } catch (error) {
      logError(`Event ${event.id} in ${consumer}:`, error);
      if (error instanceof Unavailable) return "waiting";
      if ((await failed(consumer)) < TRIES) return "failed";
      await setAside(consumer, event, error);
      continue;
    }
    await query(
      `insert into event_offsets (consumer, tx, id)
       values ($1, $2::text::xid8, $3::text::bigint)
       on conflict (tenant, consumer) do update
         set tx = excluded.tx, id = excluded.id, failures = 0, updated_at = now()
         where (event_offsets.tx, event_offsets.id) < (excluded.tx, excluded.id)`,
      [consumer, event.tx, event.id],
    );
  }
  return rows.length === BATCH ? "more" : "done";
}

/** Counts a failure of the event after the consumer's position. */
async function failed(consumer: Consumer): Promise<number> {
  const [row] = await query<{ failures: number }>(
    `insert into event_offsets (consumer, failures) values ($1, 1)
     on conflict (tenant, consumer) do update
       set failures = event_offsets.failures + 1, updated_at = now()
     returning failures`,
    [consumer],
  );
  return row.failures;
}

/** Moves past an event and leaves its letter, both or neither. */
async function setAside(
  consumer: Consumer,
  event: DomainEvent,
  error: unknown,
) {
  await query(
    `with moved as (
       update event_offsets
         set tx = $2::text::xid8, id = $3::text::bigint, failures = 0,
           updated_at = now()
         where consumer = $1 and (tx, id) < ($2::text::xid8, $3::text::bigint)
         returning 1)
     insert into dead_letters (run_id, source, event, error)
     select 'event:' || $1::text || ':' || $3::text, $1,
       jsonb_build_object('consumer', $1::text, 'id', $3::text), $4
     from moved
     on conflict (tenant, run_id) do nothing`,
    [
      consumer,
      event.tx,
      event.id,
      redact(error instanceof Error ? error.message : String(error)).slice(
        0,
        2000,
      ),
    ],
  );
}

/** Gives one consumer one event again, for a letter sent back. */
export async function deliverOne(consumer: Consumer, id: string) {
  const [row] = await query(
    `select ${COLUMNS} from events e where e.id = $1::text::bigint`,
    [id],
  );
  if (row) await read(consumer, DomainEvent.parse(row));
}

const Position = z.object({
  consumer: z.enum(CONSUMERS),
  /** The last event it read, or null before the first. */
  readTo: z.string().nullable(),
  behind: z.number(),
  /** How often the next event has failed. */
  failures: z.number(),
});
export type Position = z.infer<typeof Position>;

/** Where each consumer is, for the admin page. */
export async function positions(): Promise<Position[]> {
  await io();
  const rows = await query(
    `select c.consumer, nullif(o.id, 0)::text as "readTo",
       coalesce(o.failures, 0) as failures,
       (select count(*)::int from events e
        where o.consumer is null or (e.tx, e.id) > (o.tx, o.id)) as behind
     from unnest(string_to_array($1, ',')) as c (consumer)
     left join event_offsets o on o.consumer = c.consumer`,
    [CONSUMERS.join()],
  );
  return rows.map((row) => Position.parse(row));
}

/** How many events each consumer has left unread for that many minutes. */
export async function waiting(
  minutes: number,
): Promise<{ consumer: Consumer; count: number }[]> {
  return query(
    `select c.consumer, count(*)::int as count
     from unnest(string_to_array($1, ',')) as c (consumer)
     left join event_offsets o on o.consumer = c.consumer
     join events e on o.consumer is null or (e.tx, e.id) > (o.tx, o.id)
     where e.created_at < now() - make_interval(mins => $2)
     group by c.consumer order by c.consumer`,
    [CONSUMERS.join(), minutes],
  );
}

/** The newest events first. */
export async function listEvents(limit = 20): Promise<DomainEvent[]> {
  await io();
  const rows = await query(
    `select ${COLUMNS} from events e order by e.tx desc, e.id desc limit $1`,
    [limit],
  );
  return rows.map((row) => DomainEvent.parse(row));
}
