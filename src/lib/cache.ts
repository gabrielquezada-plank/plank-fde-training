import { io } from "next/cache";
import { after } from "next/server";
import { z } from "zod";

import { query } from "@/lib/db";
import { redact } from "@/lib/redact";
import { currentTrace } from "@/lib/tracing";

/**
 * A cache for reads of sources WorkBot doesn't copy, such as public web
 * pages, kept in Postgres because a serverless function's memory doesn't
 * outlive its request. An entry belongs to the caller of the current trace
 * context, so one caller never gets another's value; outside any context the
 * caller is tracing's fixed "unknown".
 */

/** How a read went: fresh from the cache, old but served, or fetched. */
export type CacheOutcome = "hit" | "stale" | "miss";

export type Cached = { value: string; fetchedAt: Date; outcome: CacheOutcome };

const Entry = z.object({ value: z.string(), fetched_at: z.coerce.date() });

/**
 * The value under key, fetched when the caller has none. A value older than
 * maxAgeMs is still returned, and its replacement starts without being
 * waited for (stale-while-revalidate); a failed replacement keeps the old
 * value. Two stale reads at once may both refetch, which costs one extra
 * fetch and is accepted. Every read is logged with its outcome and the age
 * of what it served.
 */
export async function cached(
  key: string,
  maxAgeMs: number,
  fetch: () => Promise<string>,
): Promise<Cached> {
  const { caller } = currentTrace();
  const rows = await query(
    `select value, fetched_at from cache where caller = $1 and key = $2`,
    [caller, key],
  );
  if (rows.length === 0) {
    const value = await fetch();
    const fetchedAt = await store(caller, key, value);
    await logRead("miss", 0);
    return { value, fetchedAt, outcome: "miss" };
  }
  const entry = Entry.parse(rows[0]);
  const age = Date.now() - entry.fetched_at.getTime();
  const outcome = age > maxAgeMs ? "stale" : "hit";
  await logRead(outcome, Math.round(age / 1000));
  if (outcome === "stale") {
    later(async () => {
      try {
        await store(caller, key, await fetch());
      } catch (error) {
        console.error(
          redact(
            `Cache: kept the old ${key}; its replacement failed: ${(error as Error).message}`,
          ),
        );
      }
    });
  }
  return { value: entry.value, fetchedAt: entry.fetched_at, outcome };
}

async function store(caller: string, key: string, value: string) {
  const fetchedAt = new Date();
  await query(
    `insert into cache (caller, key, value, fetched_at) values ($1, $2, $3, $4)
     on conflict (tenant, caller, key)
     do update set value = excluded.value, fetched_at = excluded.fetched_at`,
    [caller, key, value, fetchedAt],
  );
  return fetchedAt;
}

/** Logs one read for the card. Best-effort, like the traces: a failed log never fails the read. */
async function logRead(outcome: CacheOutcome, ageSeconds: number) {
  try {
    await query(
      `insert into cache_reads (outcome, age_seconds) values ($1, $2)`,
      [outcome, ageSeconds],
    );
  } catch (error) {
    console.error("cache_reads:", error);
  }
}

/**
 * Runs work after the response in a route, through Next's after(), which
 * keeps the function alive for it. Outside a request, as in the terminal or
 * a test, after() throws, and the work runs as a floating promise.
 */
function later(work: () => Promise<void>) {
  try {
    after(work);
  } catch {
    void work();
  }
}

/** A fetch time as the answer states it: 14:02 UTC, with the date when it isn't today. */
export function asOf(fetchedAt: Date): string {
  const time = `${fetchedAt.toISOString().slice(11, 16)} UTC`;
  const day = fetchedAt.toISOString().slice(0, 10);
  return day === new Date().toISOString().slice(0, 10)
    ? time
    : `${day} ${time}`;
}

const Summary = z.object({
  reads: z.coerce.number().int(),
  hits: z.coerce.number().int(),
  stale: z.coerce.number().int(),
  misses: z.coerce.number().int(),
  age: z.coerce.number().nullable(),
});
export type CacheSummary = z.infer<typeof Summary>;

/** The last 7 days of reads: how many, how each went, and the median age served in seconds. */
export async function cacheSummary(): Promise<CacheSummary> {
  await io();
  const rows = await query(
    `select count(*) as reads,
       count(*) filter (where outcome = 'hit') as hits,
       count(*) filter (where outcome = 'stale') as stale,
       count(*) filter (where outcome = 'miss') as misses,
       percentile_cont(0.5) within group (order by age_seconds) as age
     from cache_reads where at > now() - interval '7 days'`,
  );
  return Summary.parse(rows[0]);
}
