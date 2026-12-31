import { io } from "next/cache";
import { z } from "zod";

import { inngest } from "@/inngest/client";
import {
  type Consumer,
  CONSUMERS,
  documentReceived,
  eventsRequested,
  messageReceived,
  remindersRequested,
  retentionRequested,
  ticketsReconcileRequested,
  ticketsSyncRequested,
  watchRequested,
} from "@/inngest/events";
import { query } from "@/lib/db";
import { markFailed, reopen } from "@/lib/inbox";
import { giveUp, reopenReply } from "@/lib/outbound";
import { redact } from "@/lib/redact";

/*
 * The runs that gave up, kept until someone looks at them. Each can be sent
 * back once; if it fails again, that run leaves a letter of its own.
 */

/** Each function's name on the page, and the event that starts it again. */
export const SOURCES = {
  "document-approval": { label: "Documents", event: documentReceived.name },
  "channel-reply": { label: "Phone replies", event: messageReceived.name },
  notifications: { label: "Team notices", event: eventsRequested.name },
  analytics: { label: "Analytics", event: eventsRequested.name },
  "deliver-events": { label: "Event delivery", event: eventsRequested.name },
  reminders: { label: "Reminders", event: remindersRequested.name },
  watch: { label: "Hourly watch", event: watchRequested.name },
  sync: { label: "Ticket sync", event: ticketsSyncRequested.name },
  reconcile: {
    label: "Ticket reconcile",
    event: ticketsReconcileRequested.name,
  },
  retention: { label: "Nightly deletion", event: retentionRequested.name },
} as const;
export type LetterSource = keyof typeof SOURCES;
const Source = z.enum(
  Object.keys(SOURCES) as [LetterSource, ...LetterSource[]],
);

/** What Inngest hands a failure handler, as far as a letter needs it. */
type Failure = {
  event: { data: { run_id: string; event: { data?: unknown } } };
  error: Error;
};

/**
 * Keeps a run that gave up, once however often its handler runs. The error can
 * quote what was sent, so it is redacted. A scheduled run has no owner.
 */
export async function keepLetter(
  source: LetterSource,
  { event, error }: Failure,
  owner?: string,
): Promise<void> {
  await query(
    `insert into dead_letters (run_id, source, event, owner, error)
     values ($1, $2, $3::text::jsonb, $4, $5)
     on conflict (tenant, run_id) do nothing`,
    [
      event.data.run_id,
      source,
      // A schedule's own event can't be sent, and holds nothing.
      JSON.stringify(
        owner || CONSUMERS.includes(source as Consumer)
          ? event.data.event.data
          : {},
      ),
      owner ?? null,
      redact(error.message).slice(0, 2000),
    ],
  );
}

const Letter = z.object({
  /** The id of the run that gave up. */
  id: z.string(),
  source: Source,
  event: z.record(z.string(), z.unknown()),
  owner: z.string(),
  error: z.string(),
  createdAt: z.date(),
  sentAt: z.date().nullable(),
  sentBy: z.string().nullable(),
  /** Why sending it back would do nothing, or null. */
  blocked: z.string().nullable(),
});
export type Letter = z.infer<typeof Letter>;

// The owner is a user's key or a phone's id. A phone shows only its end.
const OWNER = `coalesce(u.name,
  case c.channel when 'sms' then 'SMS' else 'WhatsApp' end
    || ' …' || right(c.address, 4),
  case when l.owner is null then 'WorkBot'
    when l.source = 'channel-reply' then 'A phone' else 'Someone' end)`;
const FROM = `from dead_letters l
  left join users u on 'user:' || u.id = l.owner
  left join channels c on c.id::text = l.owner`;

const LETTERS = `select l.run_id as id, l.source, l.event, ${OWNER} as owner,
    l.error, l.created_at as "createdAt", l.sent_at as "sentAt",
    s.name as "sentBy",
    case l.source
      when 'document-approval' then case
        when i.bytes is null then 'Its file was deleted'
        when i.status = 'stored' then 'It was already filed'
        when i.status <> 'failed' then 'It is no longer failed' end
      when 'channel-reply' then case
        when m.id is null then 'Its message was deleted'
        when o.sid is not null then 'The reply was already sent' end
      else case when l.event->>'consumer' is not null and e.id is null
        then 'Its event was deleted' end
    end as blocked
  ${FROM}
  left join users s on 'user:' || s.id = l.sent_by
  left join inbox i on i.id::text = l.event->>'id'
  left join inbound m on m.id = l.event->>'id'
  left join outbound o on o.reply_to = l.event->>'id'
  left join events e on e.id::text = l.event->>'id'`;

/** The newest letters first. */
export async function listLetters(limit = 100): Promise<Letter[]> {
  await io();
  const rows = await query(
    `${LETTERS} order by l.created_at desc, l.run_id limit $1`,
    [limit],
  );
  return rows.map((row) => Letter.parse(row));
}

const Count = z.object({
  source: Source,
  owner: z.string(),
  count: z.number(),
});

/** How many letters nobody has sent back, by source and owner. */
export async function countLetters(): Promise<z.infer<typeof Count>[]> {
  const rows = await query(
    `select l.source, ${OWNER} as owner, count(*)::int as count ${FROM}
     where l.sent_at is null
     group by l.source, l.owner, 2 order by 3 desc, 1, 2`,
  );
  return rows.map((row) => Count.parse(row));
}

/** How many runs gave up in the last hours, for the watch. */
export async function newLetters(hours: number): Promise<number> {
  const [row] = await query<{ count: number }>(
    `select count(*)::int as count from dead_letters
     where created_at > now() - make_interval(hours => $1)`,
    [hours],
  );
  return row.count;
}

/**
 * Starts a letter's work again, once. Returns why it didn't, or nothing. The
 * event gets an id of the letter's: the engine drops a repeat of the first
 * event's id for a day, and a second send of this one is dropped the same way.
 */
export async function sendBack(
  id: string,
  by: string,
): Promise<string | undefined> {
  const [row] = await query(`${LETTERS} where l.run_id = $1`, [id]);
  if (!row) return "That letter was deleted.";
  const letter = Letter.parse(row);
  if (letter.blocked) return `${letter.blocked}, so there is nothing to run.`;
  // The update takes the letter, so 2 clicks send one.
  const [taken] = await query(
    `update dead_letters set sent_at = now(), sent_by = $2
     where run_id = $1 and sent_at is null returning run_id`,
    [id, by],
  );
  if (!taken) return "It was already sent back.";

  const subject = String(letter.event.id);
  try {
    if (letter.source === "document-approval") await reopen(subject);
    if (letter.source === "channel-reply") await reopenReply(subject);
    await inngest.send({
      id: `dead-letter:${id}`,
      name: SOURCES[letter.source].event,
      data: letter.event,
    });
  } catch (error) {
    // Nothing started, as far as we know: put both back as they were.
    if (letter.source === "document-approval") {
      await markFailed(subject, letter.error);
    }
    if (letter.source === "channel-reply") await giveUp(subject, letter.error);
    await query(
      "update dead_letters set sent_at = null, sent_by = null where run_id = $1",
      [id],
    );
    throw error;
  }
}
