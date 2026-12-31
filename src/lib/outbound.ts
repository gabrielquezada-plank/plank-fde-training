import { z } from "zod";

import { query } from "@/lib/db";
import { TWILIO_TEMPLATE_SID } from "@/lib/env";
import { redact } from "@/lib/redact";
import { type Phone, sendMessage } from "@/lib/twilio";

/*
 * The replies WorkBot sends to phones, and what became of each.
 */

/** In order; a report never moves a row back. Failed and delivered both end. */
const RANK = {
  queued: 0,
  accepted: 1,
  sent: 2,
  delivered: 3,
  undelivered: 3,
  failed: 3,
  read: 4,
} as const;
export type Status = keyof typeof RANK;

/** Twilio's words for a message's state, in ours. Others change nothing. */
const REPORTED: Record<string, Status> = {
  accepted: "accepted",
  queued: "accepted",
  sending: "accepted",
  sent: "sent",
  delivered: "delivered",
  undelivered: "undelivered",
  failed: "failed",
  read: "read",
};

const Outbound = z.object({
  id: z.uuid(),
  channel: z.enum(["whatsapp", "sms"]),
  address: z.string(),
  person: z.string(),
  body: z.string(),
  status: z.enum(Object.keys(RANK) as [Status, ...Status[]]),
  sid: z.string().nullable(),
  error: z.string().nullable(),
  createdAt: z.date(),
});
export type Outbound = z.infer<typeof Outbound>;

const COLUMNS = `id, channel, address, person, body, status, sid, error,
  created_at as "createdAt"`;

/** The reply to an incoming message, if there is one already. */
export async function replyTo(inbound: string): Promise<Outbound | undefined> {
  const [row] = await query(
    `select ${COLUMNS} from outbound where reply_to = $1`,
    [inbound],
  );
  return row && Outbound.parse(row);
}

/** Queues the one reply an incoming message gets, and returns its id. */
export async function queueReply(
  inbound: string,
  { channel, address }: Phone,
  person: string,
  body: string,
): Promise<string> {
  await query(
    `insert into outbound (reply_to, channel, address, person, body)
     values ($1, $2, $3, $4, $5) on conflict (tenant, reply_to) do nothing`,
    [inbound, channel, address, person, body],
  );
  return (await replyTo(inbound))!.id;
}

/**
 * Moves a row on: to a later status, with Twilio's id if it had none. A row
 * that already carries another id is another send's, and stays.
 */
async function move(
  id: string,
  status: Status,
  { sid = null, error = null }: { sid?: string | null; error?: string | null },
): Promise<void> {
  await query(
    `update outbound set sid = coalesce(sid, $3), updated_at = now(),
       error = case when $4::int > rank then $5 else error end,
       status = case when $4::int > rank then $2 else status end,
       rank = greatest(rank, $4::int)
     where id = $1 and (sid is null or $3::text is null or sid = $3)`,
    [id, status, sid, RANK[status], error],
  );
}

/**
 * Sends a queued reply. It throws when the send is worth another try, and
 * then the caller runs it again. A reply that has Twilio's id is never sent
 * again. Between Twilio accepting it and the id being stored there is a gap: a
 * crash there sends it twice, unless Twilio's report arrives first.
 */
export async function deliver(id: string): Promise<Status> {
  const [found] = await query(
    `select ${COLUMNS}, (
       select max(received_at) > now() - interval '24 hours' from inbound
       where inbound.channel = outbound.channel
         and inbound.address = outbound.address) as open, (
       select opted_out from channels
       where channels.channel = outbound.channel
         and channels.address = outbound.address) as "optedOut"
     from outbound where id = $1`,
    [id],
  );
  const row = Outbound.extend({
    open: z.boolean().nullable(),
    optedOut: z.boolean().nullable(),
  }).parse(found);
  if (row.sid || row.status !== "queued") return row.status;

  const fail = async (error: string) => {
    await move(id, "failed", { error });
    return "failed" as const;
  };
  const to: Phone = { channel: row.channel, address: row.address };
  if (row.optedOut) {
    return fail("the person asked not to be written to");
  }
  // WhatsApp takes free text for 24 hours after the person last wrote.
  const closed = row.channel === "whatsapp" && !row.open;
  if (closed && !TWILIO_TEMPLATE_SID) {
    return fail(
      "outside WhatsApp's 24-hour window, and no approved template is set",
    );
  }
  const sent = await sendMessage(
    id,
    to,
    closed ? { template: TWILIO_TEMPLATE_SID! } : { text: row.body },
  );
  if (sent.outcome === "accepted") {
    await move(id, "accepted", { sid: sent.sid });
    return "accepted";
  }
  if (sent.outcome === "refused") return fail(sent.reason);
  await query("update outbound set error = $2 where id = $1", [
    id,
    sent.reason,
  ]);
  throw new Error(sent.reason);
}

/** Records Twilio's report on a message, whenever it arrives. */
export async function recordStatus(
  id: string,
  sid: string,
  reported: string,
  code?: string,
): Promise<void> {
  const status = REPORTED[reported];
  if (!status) return;
  const failed = status === "failed" || status === "undelivered";
  await move(id, status, {
    sid,
    error: failed ? `Twilio ${code || "gave no code"}` : null,
  });
}

/**
 * Marks a reply failed once its run has spent its retries. Without a reply,
 * the assistant's turn is what failed, and a row says so.
 */
export async function giveUp(inbound: string, reason: string): Promise<void> {
  const error = redact(reason);
  const reply = await replyTo(inbound);
  if (reply) {
    if (!reply.sid) await move(reply.id, "failed", { error });
    return;
  }
  await query(
    `insert into outbound
       (reply_to, channel, address, person, body, status, rank, error)
     select id, channel, address, channel || ':' || address, '', 'failed', $2, $3
     from inbound where id = $1
     on conflict (tenant, reply_to) do nothing`,
    [inbound, RANK.failed, `no reply was written: ${error}`],
  );
}

/**
 * Undoes giveUp, for the run to start again: a reply that was written waits to
 * be sent, and a row that only says none was written goes. One that Twilio
 * took stays as it is.
 */
export async function reopenReply(inbound: string): Promise<void> {
  const given = "reply_to = $1 and sid is null and status = 'failed'";
  await query(`delete from outbound where ${given} and body = ''`, [inbound]);
  await query(
    `update outbound set status = 'queued', rank = 0, error = null,
       updated_at = now() where ${given}`,
    [inbound],
  );
}

/** The newest replies first. */
export async function listOutbound(limit = 100): Promise<Outbound[]> {
  const rows = await query(
    `select ${COLUMNS} from outbound order by created_at desc, id limit $1`,
    [limit],
  );
  return rows.map((row) => Outbound.parse(row));
}
