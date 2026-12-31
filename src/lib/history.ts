import type { UIMessage } from "ai";

import { type Channel, via } from "@/lib/channel-model";
import { query } from "@/lib/db";

/*
 * Conversations on the server, so that one can go on from another channel.
 * Each belongs to a person: a user, or else a browser (src/lib/memory-owner.ts).
 * The person is matched in every statement, so someone else's conversation id
 * reads as not found and changes nothing.
 */

/** The newest messages a conversation keeps. */
export const MAX_MESSAGES = 200;

type Copy = { messages: UIMessage[] };

/**
 * Starts a turn: the person's conversation, made empty when it's new.
 * Undefined when the id is another person's. The row exists before the reply
 * does, so a save that finds none knows the conversation was deleted.
 */
export async function openConversation(
  id: string,
  person: string,
): Promise<UIMessage[] | undefined> {
  const [row] = await query<Copy>(
    `insert into conversations (id, person) values ($1, $2)
     on conflict (tenant, id) do update set updated_at = now()
       where conversations.person = excluded.person
     returning messages`,
    [id, person],
  );
  return row?.messages;
}

/** The person's conversation as it is; undefined when there is none. */
export async function readConversation(
  id: string,
  person: string,
): Promise<UIMessage[] | undefined> {
  const [row] = await query<Copy>(
    "select messages from conversations where id = $1 and person = $2",
    [id, person],
  );
  return row?.messages;
}

/**
 * Adds messages at the end, marked with their channel, and keeps the newest
 * MAX_MESSAGES. It adds in SQL to what the row holds at that moment, so 2
 * channels saving at once both land, and a message already there is skipped.
 * It never brings back a deleted conversation.
 */
export async function addMessages(
  id: string,
  person: string,
  channel: Channel,
  messages: UIMessage[],
): Promise<void> {
  await query(
    `update conversations set updated_at = now(),
       messages = jsonb_path_query_array(
         messages || coalesce((
           select jsonb_agg(added.message order by added.at)
           from jsonb_array_elements($3::text::jsonb)
             with ordinality as added (message, at)
           where not exists (
             select 1 from jsonb_array_elements(conversations.messages) as held
             where held->>'id' = added.message->>'id')
         ), '[]'),
         '$[last - ${MAX_MESSAGES - 1} to last]')
     where id = $1 and person = $2`,
    [id, person, JSON.stringify(messages.map((m) => via(channel, m)))],
  );
}

/** Deletes one of the person's conversations, and stops its reply. */
export async function deleteConversation(
  id: string,
  person: string,
): Promise<void> {
  await query(
    `with replies as (
       delete from reply_parts where conversation = $1 and person = $2)
     delete from conversations where id = $1 and person = $2`,
    [id, person],
  );
}

/** Deletes every conversation of the person, whatever browser it's in. */
export async function deleteConversations(person: string): Promise<void> {
  await query(
    `with replies as (delete from reply_parts where person = $1)
     delete from conversations where person = $1`,
    [person],
  );
}

/*
 * For an admin only, in /admin/channels: the conversations a phone or Slack
 * took part in. One that stayed on the web is found by neither function.
 */

const ON_A_CHANNEL = `jsonb_path_exists(messages,
  '$[*].metadata.channel ? (@ != "web")')`;

/** One of those conversations, in a list. */
export type ChannelConversation = {
  id: string;
  person: string;
  /** The user's name, when the person is one. */
  name: string | null;
  channels: Channel[];
  count: number;
  updatedAt: Date;
};

const NAMED = `(select name from users where 'user:' || users.id = person)
  as name`;

/** The latest first. */
export const listChannelConversations = (limit = 50) =>
  query<ChannelConversation>(
    `select id, person, ${NAMED},
       jsonb_array_length(messages) as count, updated_at as "updatedAt",
       (select jsonb_agg(distinct coalesce(m->'metadata'->>'channel', 'web'))
        from jsonb_array_elements(messages) as m) as channels
     from conversations where ${ON_A_CHANNEL}
     order by updated_at desc, id limit $1`,
    [limit],
  );

/** One of them, whole; undefined for any other id. */
export async function readChannelConversation(
  id: string,
): Promise<
  | (Pick<ChannelConversation, "person" | "name"> & { messages: UIMessage[] })
  | undefined
> {
  const [row] = await query<
    Pick<ChannelConversation, "person" | "name"> & Copy
  >(
    `select person, ${NAMED}, messages from conversations
     where id = $1 and ${ON_A_CHANNEL}`,
    [id],
  );
  return row;
}
