import { io } from "next/cache";
import { z } from "zod";

import { query } from "@/lib/db";

/**
 * How fresh the copy is, measured rather than assumed. Each path that
 * writes a ticket logs how old the change was when it landed; a full pull
 * logs the rows it had to fix. The admin page reads the medians.
 */

/** A path into the copy, and what a full pull found behind the others. */
export type SyncPath = "pull" | "webhook" | "missed" | "gone";

/** Seconds from a change to now: its lag when it lands. Never negative. */
export const lagSince = (updatedAt: string) =>
  Math.max(0, Math.round((Date.now() - Date.parse(updatedAt)) / 1000));

/** Logs one ticket's landing on a path, with its lag when it has one. */
export async function logSync(
  path: SyncPath,
  ticketId: string,
  lagSeconds: number | null = null,
): Promise<void> {
  await query(
    `insert into sync_log (path, ticket_id, lag_seconds) values ($1, $2, $3)`,
    [path, ticketId, lagSeconds],
  );
}

const Stats = z.object({
  tickets: z.coerce.number().int(),
  contacts: z.coerce.number().int(),
  webhook: z.coerce.number().nullable(),
  webhooks: z.coerce.number().int(),
  pull: z.coerce.number().nullable(),
  pulls: z.coerce.number().int(),
  missed: z.coerce.number().int(),
  gone: z.coerce.number().int(),
});
export type Freshness = z.infer<typeof Stats>;

/**
 * The copy's size, the median lag by webhook and by pull over the last 7
 * days with how many landings each median covers, and what full pulls found
 * in the last day.
 */
export async function freshness(): Promise<Freshness> {
  await io();
  const median = (path: SyncPath) =>
    `(select percentile_cont(0.5) within group (order by lag_seconds)
      from sync_log where path = '${path}' and at > now() - interval '7 days')`;
  const count = (path: SyncPath, since: string) =>
    `(select count(*) from sync_log where path = '${path}'
      and at > now() - interval '${since}')`;
  const rows = await query(
    `select
       (select count(*) from tickets) as tickets,
       (select count(*) from contacts) as contacts,
       ${median("webhook")} as webhook, ${count("webhook", "7 days")} as webhooks,
       ${median("pull")} as pull, ${count("pull", "7 days")} as pulls,
       ${count("missed", "1 day")} as missed, ${count("gone", "1 day")} as gone`,
  );
  return Stats.parse(rows[0]);
}
