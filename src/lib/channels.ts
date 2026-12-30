import { createHash, randomBytes } from "node:crypto";

import { z } from "zod";

import {
  type Address,
  CHANNEL_LABELS,
  LINK_MINUTES,
  type Sender,
} from "@/lib/channel-model";
import { customer } from "@/lib/customer";
import { query } from "@/lib/db";
import { hit, LINK_ATTEMPTS } from "@/lib/rate-limit";
import { User } from "@/lib/roles";

/*
 * Who is writing on a phone or in Slack. A number or a name proves nothing
 * about a person, so an address joins one only by sending a one-time code that
 * the person was shown elsewhere. Until then it is a person of its own.
 *
 * Every function that takes an Address trusts it. Call them only after the
 * provider's signature on the message has been checked: a forged address
 * would read and write as whoever linked it.
 */

/** 32 characters, so a random byte maps to one evenly; no 0, O, 1 or I. */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const hashOf = (code: string) =>
  createHash("sha256").update(code).digest("hex");

/**
 * A code that links whoever sends it to this person and conversation. Valid
 * for LINK_MINUTES and once. A person has one at a time: a new one cancels the
 * last. The caller checks that the conversation is the person's.
 */
export async function linkCode(
  person: string,
  conversation: string,
): Promise<string> {
  const code = [...randomBytes(8)].map((b) => ALPHABET[b % 32]).join("");
  await query(
    `insert into link_codes (person, hash, conversation, expires_at)
     values ($1, $2, $3, now() + make_interval(mins => $4))
     on conflict (tenant, person) do update set hash = excluded.hash,
       conversation = excluded.conversation, expires_at = excluded.expires_at`,
    [person, hashOf(code), conversation, LINK_MINUTES],
  );
  return code;
}

/**
 * Whether a row's link still holds. A user's does while a key they had when
 * they linked is live, so revoking their keys ends it, and a key issued later
 * doesn't bring back a lost phone's.
 */
const HOLDS = `(channels.linked_at is not null and (
  channels.person not like 'user:%' or exists (
    select 1 from keys where 'user:' || keys.user_id = channels.person
      and keys.revoked_at is null and keys.created_at <= channels.linked_at)))`;

/** Makes a row its address's own again, with a new conversation. */
const OWN = `person = channels.channel || ':' || channels.address,
  conversation = gen_random_uuid()::text, linked_at = null`;

/**
 * Who sent a message, and which conversation it continues. Call it for each
 * message: the role is read here every time and stored nowhere, so a change
 * takes effect at once. Without a user, the tools are the public's.
 */
export async function senderOf({ channel, address }: Address): Promise<Sender> {
  // A link that no longer holds ends for good.
  await query(
    `update channels set ${OWN}
     where channel = $1 and address = $2 and linked_at is not null
       and not ${HOLDS}`,
    [channel, address],
  );
  const [row] = await query(
    `with sender as (
       insert into channels (channel, address, person, conversation)
       values ($1::text, $2::text, $1::text || ':' || $2::text,
         gen_random_uuid()::text)
       on conflict (tenant, channel, address) do update set wrote_at = now()
       returning id, person, conversation, opted_out)
     select id, person, conversation, opted_out as "optedOut",
       (select jsonb_build_object('id', users.id, 'name', name, 'kind', kind,
          'role', role)
        from users where 'user:' || users.id = person) as user
     from sender`,
    [channel, address],
  );
  return z
    .object({
      id: z.uuid(),
      person: z.string(),
      conversation: z.string(),
      optedOut: z.boolean(),
      user: User.nullable().transform((user) => user ?? undefined),
    })
    .parse(row);
}

/** Silences an address, or ends that. Only this one, not the person's others. */
export async function setOptedOut(
  { channel, address }: Address,
  optedOut: boolean,
): Promise<void> {
  await senderOf({ channel, address });
  await query(
    "update channels set opted_out = $3 where channel = $1 and address = $2",
    [channel, address, optedOut],
  );
}

/**
 * Answers `link <code>` and `unlink`; undefined for any other text, which is
 * the assistant's to answer. A wrong, used or expired code gets one reply.
 */
export async function linkCommand(
  { channel, address }: Address,
  text: string,
): Promise<string | undefined> {
  const label = CHANNEL_LABELS[channel];
  const command = text.trim();
  if (/^unlink$/i.test(command)) {
    const rows = await query(
      `update channels set ${OWN}
       where channel = $1 and address = $2 and linked_at is not null
       returning 1`,
      [channel, address],
    );
    if (channel === "slack") {
      return rows.length > 0
        ? `Unlinked. ${customer.assistant} no longer knows who you are in Slack.`
        : "This Slack account isn't linked to anyone.";
    }
    return rows.length > 0
      ? `Unlinked. What you write on ${label} from now on is a conversation of its own.`
      : `This ${label} isn't linked to another chat.`;
  }

  const code = /^link\s+([a-z0-9]{8})$/i.exec(command)?.[1].toUpperCase();
  if (!code) return undefined;
  const { allowed } = await hit(
    `${LINK_ATTEMPTS.scope}:${channel}:${address}`,
    LINK_ATTEMPTS.limit,
    new Date(),
    LINK_ATTEMPTS.per,
  );
  if (!allowed) return LINK_ATTEMPTS.message;
  // Deleting the code claims it: of 2 messages at once, one finds it.
  const linked = await query(
    `with claimed as (
       delete from link_codes where hash = $3 and expires_at > now()
       returning person, conversation)
     insert into channels
       (channel, address, person, conversation, linked_at)
     select $1, $2, person, conversation, now() from claimed
     on conflict (tenant, channel, address) do update set
       person = excluded.person, conversation = excluded.conversation,
       linked_at = excluded.linked_at, wrote_at = now()
     returning 1`,
    [channel, address, hashOf(code)],
  );
  if (linked.length === 0) {
    return `That code didn't work. A code works once, for ${LINK_MINUTES} minutes: get a new one and try again.`;
  }
  // In Slack the thread is the conversation, so a link sets only who writes.
  return channel === "slack"
    ? `Linked. ${customer.assistant} now answers you in Slack as whoever made the code, with what their role can do. If that wasn't you, reply "unlink".`
    : `Linked. This ${label} now continues the chat with ${customer.assistant} where the code was made, and whoever made it can read what you write here. If that wasn't you, reply "unlink".`;
}

const Link = z.object({
  id: z.uuid(),
  channel: z.enum(["whatsapp", "sms", "slack"]),
  /** The end of a phone number; none for Slack, whose ids say nothing. */
  ending: z.string().nullable(),
  since: z.date(),
});
export type Link = z.infer<typeof Link>;

/** What's linked to a person. A number is cut to its end: it may be another's. */
export async function listLinks(person: string): Promise<Link[]> {
  const rows = await query(
    `select id, channel, linked_at as since,
       case when channel <> 'slack' then right(address, 4) end as ending
     from channels where person = $1 and ${HOLDS} order by linked_at`,
    [person],
  );
  return rows.map((row) => Link.parse(row));
}

/** Ends one of the person's links. */
export async function unlink(person: string, id: string): Promise<void> {
  await query(
    `update channels set ${OWN}
     where person = $1 and id = $2 and linked_at is not null`,
    [person, z.uuid().parse(id)],
  );
}

/** A phone or Slack account that wrote, for an admin. */
export type ChannelSender = {
  id: string;
  channel: Address["channel"];
  /** The end of a phone number; none for Slack. */
  ending: string | null;
  /** Whom it's linked to, while the link holds. */
  person: string | null;
  name: string | null;
  wroteAt: Date;
  /** Within the 24 hours in which WhatsApp takes free text. */
  open: boolean;
  optedOut: boolean;
};

/** Who wrote, the latest first. */
export const listSenders = (limit = 50) =>
  query<ChannelSender>(
    `select id, channel, wrote_at as "wroteAt", opted_out as "optedOut",
       wrote_at > now() - interval '24 hours' as open,
       case when channel <> 'slack' then right(address, 4) end as ending,
       case when ${HOLDS} then person end as person,
       case when ${HOLDS} then
         (select name from users where 'user:' || users.id = person)
       end as name
     from channels order by wrote_at desc, id limit $1`,
    [limit],
  );
