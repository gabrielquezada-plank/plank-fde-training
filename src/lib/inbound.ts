import { generateText, type UIMessage } from "ai";
import { z } from "zod";

import { learn, prepare } from "@/lib/assistant";
import { CHANNEL_LABELS, type Channel, type Sender } from "@/lib/channel-model";
import { linkCommand, senderOf, setOptedOut } from "@/lib/channels";
import { chatToolsFor, usable } from "@/lib/chat";
import { customer } from "@/lib/customer";
import { query } from "@/lib/db";
import { addMessages, openConversation } from "@/lib/history";
import { queueReply, replyTo } from "@/lib/outbound";
import { CHAT_BURST, hit } from "@/lib/rate-limit";
import { withTrace } from "@/lib/tracing";
import type { Phone } from "@/lib/twilio";

/*
 * The messages phones send, and the answer to each. Only messages whose
 * signature was checked get here: the address decides whose chat they join.
 */

const Inbound = z.object({
  /** Twilio's id for the message. */
  id: z.string(),
  channel: z.enum(["whatsapp", "sms"]),
  address: z.string(),
  text: z.string(),
});
export type Inbound = z.infer<typeof Inbound>;

/** Keeps a message under Twilio's id, so a redelivery adds nothing. */
export async function keepInbound(message: Inbound): Promise<void> {
  const { id, channel, address, text } = message;
  await query(
    `insert into inbound (id, channel, address, text) values ($1, $2, $3, $4)
     on conflict (tenant, id) do nothing`,
    [id, channel, address, text],
  );
}

async function readInbound(id: string): Promise<Inbound> {
  const [row] = await query(
    "select id, channel, address, text from inbound where id = $1",
    [id],
  );
  return Inbound.parse(row);
}

// Twilio's own words, so that both stop at the same ones.
const STOP = /^(stop|stopall|unsubscribe|cancel|end|quit|revoke|optout)$/i;
const START = /^(start|unstop)$/i;

/** The key a person's limits are counted under, the same as on the web. */
const limitKey = (person: string) =>
  z.uuid().safeParse(person).success ? `visitor:${person}` : person;

/**
 * Counts a message. Over a limit, the first gets a notice and the rest get
 * nothing, so nobody can make WorkBot pay for a stream of refusals.
 */
async function overLimit(
  person: string,
): Promise<{ notice?: string } | undefined> {
  const key = limitKey(person);
  const hour = await hit(key);
  if (!hour.allowed) {
    const first = (await hit(`notice:${key}`, 1)).allowed;
    return {
      notice: first
        ? "You've reached this hour's limit of messages. Try again later."
        : undefined,
    };
  }
  const { limit, per, scope } = CHAT_BURST;
  const burst = await hit(`${scope}:${key}`, limit, new Date(), per);
  if (burst.allowed) return undefined;
  const first = (await hit(`notice:${scope}:${key}`, 1, new Date(), per))
    .allowed;
  return {
    notice: first
      ? "That's a lot of messages at once. Try again in a few minutes."
      : undefined,
  };
}

/** The id of the assistant's answer to a message, in the conversation. */
const answerId = (message: string) => `${message}:reply`;

/**
 * The assistant's turn. The exchange is kept before the answer is returned,
 * so running it again finds the answer and pays for no other.
 */
async function assistant(
  { id, channel, text }: { id: string; channel: Channel; text: string },
  { person, conversation, user }: Sender,
): Promise<string> {
  const copy = (await openConversation(conversation, person)) ?? [];
  const held = copy.find((message) => message.id === answerId(id));
  if (held) return textOf(held);
  const question: UIMessage = {
    id,
    role: "user",
    parts: [{ type: "text", text }],
  };
  const before = await usable(copy, chatToolsFor(user?.role));
  const turn = await prepare({
    user,
    person,
    caller: person,
    messages: [...before.filter((message) => message.id !== id), question],
  });
  const result = await withTrace(turn.trace, () => generateText(turn.settings));
  const reply =
    result.text.trim() || "I couldn't answer that. Try asking another way.";
  await addMessages(conversation, person, channel, [
    question,
    {
      id: answerId(id),
      role: "assistant",
      parts: [{ type: "text", text: reply }],
    },
  ]);
  return reply;
}

const textOf = (message: UIMessage) =>
  message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");

/** What WorkBot answers, and whether the assistant wrote it; or nothing. */
async function answer(
  message: Inbound,
): Promise<{ person: string; body: string; learns: boolean } | undefined> {
  const from: Phone = { channel: message.channel, address: message.address };
  const text = message.text.trim();
  if (STOP.test(text)) {
    // Twilio confirms on SMS. On WhatsApp the silence is the answer.
    await setOptedOut(from, true);
    return undefined;
  }
  const back = START.test(text);
  if (back) await setOptedOut(from, false);
  const sender = await senderOf(from);
  const { person } = sender;
  const says = (body: string, learns = false) => ({ person, body, learns });
  // Twilio confirms a START on SMS itself.
  if (sender.optedOut || (back && from.channel === "sms")) return undefined;

  const over = await overLimit(person);
  if (over) return over.notice ? says(over.notice) : undefined;
  if (back) {
    return says(
      `You'll get replies from ${customer.assistant} here again. Send STOP to end them.`,
    );
  }
  const linked = await linkCommand(from, text);
  if (linked) return says(linked);
  if (!text) {
    return says(
      `${customer.assistant} can only read text on ${CHANNEL_LABELS[from.channel]}. Write your question as a message.`,
    );
  }
  return says(await assistant({ ...message, text }, sender), true);
}

/**
 * Answers a message and queues the reply. Undefined when there is nothing to
 * send. Running it again gives the same reply, and no second one.
 */
export async function takeTurn(
  id: string,
): Promise<{ reply: string; learns: boolean } | undefined> {
  const message = await readInbound(id);
  const queued = await replyTo(id);
  if (queued) return { reply: queued.id, learns: false };
  const answered = await answer(message);
  if (!answered) return undefined;
  const { person, body, learns } = answered;
  return { reply: await queueReply(id, message, person, body), learns };
}

/** Keeps what an exchange told about the person, for their next chat. */
export async function learnFrom(id: string): Promise<void> {
  const [message, reply] = [await readInbound(id), await replyTo(id)];
  if (!reply) return;
  await learn(reply.person, reply.person, {
    user: message.text,
    assistant: reply.body,
  });
}
