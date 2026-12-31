import { cron } from "inngest";

import { inngest } from "@/inngest/client";
import { CONSUMERS, retentionRequested } from "@/inngest/events";

import { keepLetter } from "@/lib/dead-letters";
import { settings } from "@/lib/customer";
import { query } from "@/lib/db";
import { DELETE_LEFTOVERS } from "@/lib/resumable";

/** Runs a delete or an update, and returns how many rows it touched. */
async function count(statement: string, params: unknown[] = []) {
  const [row] = await query<{ count: number }>(
    `with gone as (${statement} returning 1)
     select count(*)::int as count from gone`,
    params,
  );
  return row.count;
}

/** True of a row whose time in the column is over $1 days ago. */
const older = (column: string) =>
  `${column} < now() - make_interval(days => $1)`;

/**
 * Each night, deletes what has outlived its window (retentionDays in the
 * settings) and the sessions that expired. Each kind is a step of its own,
 * so a retry repeats only the one that failed. It returns how many rows went,
 * which is all it says about them. As any query, it reaches only this
 * deployment's tenant.
 */
export const retention = inngest.createFunction(
  {
    id: "retention",
    concurrency: 1,
    onFailure: (failure) => keepLetter("retention", failure),
    // 04:00 UTC, an hour after the tickets are reconciled.
    triggers: [cron("0 4 * * *"), retentionRequested],
  },
  async ({ step }) => {
    const {
      traces,
      measurements,
      documentFiles,
      sheets,
      conversations,
      senders,
      messages,
      deadLetters,
      events,
    } = settings.retentionDays;
    return {
      traces: await step.run("traces", () =>
        count(`delete from traces where ${older("created_at")}`, [traces]),
      ),
      cacheReads: await step.run("cache-reads", () =>
        count(`delete from cache_reads where ${older("at")}`, [measurements]),
      ),
      syncLog: await step.run("sync-log", () =>
        count(`delete from sync_log where ${older("at")}`, [measurements]),
      ),
      // The file goes and the row stays. Only a run that ended counts: a
      // document still waiting for a reviewer needs its file, however old.
      // updated_at says when it ended, so it isn't touched here.
      documentFiles: await step.run("document-files", () =>
        count(
          `update inbox set bytes = null
           where bytes is not null and ${older("updated_at")}
             and status in ('stored', 'rejected', 'expired', 'failed')`,
          [documentFiles],
        ),
      ),
      sheets: await step.run("sheets", () =>
        count(`delete from sheets where ${older("created_at")}`, [sheets]),
      ),
      conversations: await step.run("conversations", () =>
        count(`delete from conversations where ${older("updated_at")}`, [
          conversations,
        ]),
      ),
      // Someone who asked not to be written to keeps that, and nothing else.
      senders: await step.run("senders", async () => {
        await query(
          `update channels set person = channel || ':' || address,
             conversation = gen_random_uuid()::text, linked_at = null
           where opted_out and linked_at is not null and ${older("wrote_at")}`,
          [senders],
        );
        return count(
          `delete from channels where not opted_out and ${older("wrote_at")}`,
          [senders],
        );
      }),
      inbound: await step.run("inbound", () =>
        count(`delete from inbound where ${older("received_at")}`, [messages]),
      ),
      outbound: await step.run("outbound", () =>
        count(`delete from outbound where ${older("created_at")}`, [messages]),
      ),
      deadLetters: await step.run("dead-letters", () =>
        count(`delete from dead_letters where ${older("created_at")}`, [
          deadLetters,
        ]),
      ),
      // Never one that a consumer still has to read, however old.
      events: await step.run("events", () =>
        count(
          `delete from events where ${older("created_at")}
             and (select count(*) from event_offsets o
                  where o.consumer = any(string_to_array($2, ','))
                    and (o.tx, o.id) >= (events.tx, events.id)) = $3`,
          [events, CONSUMERS.join(), CONSUMERS.length],
        ),
      ),
      replyParts: await step.run("reply-parts", () => count(DELETE_LEFTOVERS)),
      linkCodes: await step.run("link-codes", () =>
        count("delete from link_codes where expires_at < now()"),
      ),
      chatState: await step.run("chat-state", () =>
        count("delete from chat_state where expires_at < now()"),
      ),
      sessions: await step.run("sessions", () =>
        count("delete from sessions where expires_at < now()"),
      ),
    };
  },
);
