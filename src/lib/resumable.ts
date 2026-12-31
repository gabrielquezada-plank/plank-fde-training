import { setTimeout as sleep } from "node:timers/promises";

import type { UIMessageChunk } from "ai";

import { query } from "@/lib/db";
import { logError } from "@/lib/redact";

/*
 * A copy of each web reply while it is written, in numbered parts, so that a
 * page that lost its stream can pick the reply up again. Part 0 opens the
 * reply, and a part with no body ends it. Taking part 0 away stops the reply:
 * its writer finds out with its next part. The person is matched in every
 * read, so someone else's conversation id finds nothing.
 */

/** How often the text that arrived is written down, as one part. */
const FLUSH_MS = 100;
/** With no text, such as during a tool call, an empty part this often. */
const IDLE_MS = 1_000;
/** How often a reader looks for the next part. */
const POLL_MS = 200;
/** How long an ended reply stays, for its readers to reach the end. */
const LINGER_MS = 1_000;
/** A reply with no new part for this long lost its server. */
const QUIET = "interval '10 seconds'";

/** Deletes what replies that never ended left behind. */
export const DELETE_LEFTOVERS = `delete from reply_parts where reply in (
  select reply from reply_parts group by reply
  having max(created_at) < now() - interval '1 minute')`;

/**
 * Opens a reply's copy, clearing old leftovers. Nothing here delays or fails
 * the reply itself: a write that fails is logged, and ends the copy alone.
 */
export function startReply(id: string, conversation: string, person: string) {
  const stop = new AbortController();
  let part = 0;
  let over = false;

  async function attempt(work: () => Promise<unknown>) {
    if (over) return;
    try {
      await work();
    } catch (error) {
      over = true;
      logError("Could not keep a copy of the reply", error);
    }
  }
  const remove = () => query("delete from reply_parts where reply = $1", [id]);

  const opened = attempt(() =>
    query(
      `with old as (${DELETE_LEFTOVERS})
       insert into reply_parts (reply, n, conversation, person, body)
       values ($1, 0, $2, $3, '')`,
      [id, conversation, person],
    ),
  );

  async function write(body: string | null) {
    await opened;
    await attempt(async () => {
      const rows = await query(
        `insert into reply_parts (reply, n, conversation, person, body)
         select reply, $2, conversation, person, $3 from reply_parts
         where reply = $1 and n = 0 returning n`,
        [id, ++part, body],
      );
      if (rows.length > 0) return;
      over = true;
      stop.abort();
      // A part written while the others were being deleted.
      await remove();
    });
  }

  return {
    /** Aborts when the person stops the reply or deletes its conversation. */
    signal: stop.signal,

    /** Reads the stream to its end, whoever else is reading, and copies it. */
    async record(stream: ReadableStream<string>): Promise<void> {
      let body = "";
      let open = true;
      const reading = (async () => {
        const reader = stream.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) return;
          body += value;
        }
      })()
        .catch((error) => logError("The reply's stream broke", error))
        .finally(() => (open = false));
      let wrote = Date.now();
      for (;;) {
        const last = !open;
        if (body || Date.now() - wrote >= IDLE_MS) {
          const text = body;
          body = "";
          wrote = Date.now();
          await write(text);
        }
        if (last) return;
        await Promise.race([reading, sleep(FLUSH_MS)]);
      }
    },

    /** Marks the reply as over, and deletes its copy once readers have it. */
    async end(): Promise<void> {
      await write(null);
      if (over) return;
      await sleep(LINGER_MS);
      await attempt(remove);
    },
  };
}

/** The person's newest reply still being written, in one conversation or any. */
export async function replyUnderWay(
  person: string,
  conversation?: string,
): Promise<{ reply: string; conversation: string } | undefined> {
  const [row] = await query<{ reply: string; conversation: string }>(
    `select reply, conversation from reply_parts
     where person = $1 and ($2::text is null or conversation = $2)
     group by reply, conversation
     having min(n) = 0 and bool_and(body is not null)
       and max(created_at) > now() - ${QUIET}
     order by min(created_at) desc limit 1`,
    [person, conversation ?? null],
  );
  return row;
}

/** What a page reads when the reply's server stopped halfway. */
const CUT_OFF = `data: ${JSON.stringify({
  type: "error",
  errorText: "The reply was cut off.",
} satisfies UIMessageChunk)}\n\n`;

/** The reply from its first part, followed to its end. */
export function followReply(reply: string): ReadableStream<string> {
  let left = false;
  return new ReadableStream({
    // Not at the reader's pace: the parts go soon after the reply ends.
    async start(controller) {
      let last = -1;
      while (!left) {
        // Part 0 comes each time, and tells a quiet reply from one taken away.
        const parts = await query<{
          n: number;
          body: string | null;
          quiet: boolean;
        }>(
          `select n, body, max(created_at) over () < now() - ${QUIET} as quiet
           from reply_parts where reply = $1 and (n = 0 or n >= $2) order by n`,
          [reply, Math.max(last, 0)],
        );
        if (left) return;
        const fresh = parts.filter(({ n }) => n > last);
        const body = fresh.map((part) => part.body ?? "").join("");
        if (body) controller.enqueue(body);
        last = fresh.at(-1)?.n ?? last;
        const ended = parts[0]?.n !== 0 || parts.at(-1)?.body === null;
        if (ended || parts[0].quiet) {
          if (!ended) controller.enqueue(CUT_OFF);
          return controller.close();
        }
        await sleep(POLL_MS);
      }
    },
    cancel() {
      left = true;
    },
  });
}

/** Stops one reply of the person's; any other id changes nothing. */
export async function stopReply(
  reply: string,
  conversation: string,
  person: string,
): Promise<void> {
  await query(
    `delete from reply_parts
     where reply = $1 and conversation = $2 and person = $3`,
    [reply, conversation, person],
  );
}
