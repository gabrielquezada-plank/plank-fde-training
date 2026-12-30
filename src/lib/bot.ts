import { createSlackAdapter, SlackFormatConverter } from "@chat-adapter/slack";
import { verifySlackRequest } from "@chat-adapter/slack/webhook";
import {
  Card,
  CardText,
  Chat,
  type Message,
  type MessageContext,
  ConsoleLogger,
  type PostableMessage,
  type Thread,
} from "chat";
import { z } from "zod";

import { MAX_MESSAGE_LENGTH } from "@/app/api/chat/types";
import { answer } from "@/lib/assistant";
import { cut } from "@/lib/channel-format";
import { linkCommand, senderOf } from "@/lib/channels";
import { chatState } from "@/lib/chat-state";
import { customer } from "@/lib/customer";
import { SLACK_BOT_TOKEN, SLACK_SIGNING_SECRET } from "@/lib/env";
import { overLimit } from "@/lib/inbound";
import { logError } from "@/lib/redact";

/*
 * WorkBot in Slack, through the Chat SDK. A mention starts a thread the bot
 * follows, and the thread is the conversation: it belongs to the thread, not
 * to a person, since several write in it. Each author's linked account sets
 * the role of their own turn.
 */

/** The fields of a message that say whose it is; Slack sends more. */
const Raw = z.object({
  user: z.string(),
  user_team: z.string().optional(),
  team: z.string().optional(),
  team_id: z.string().optional(),
});

/** The author's id with their workspace's: neither a name nor an email. */
function addressOf(message: Message): string {
  const { user, user_team, team, team_id } = Raw.parse(message.raw);
  const workspace = user_team ?? team ?? team_id;
  if (!workspace) throw new Error("a Slack message names no workspace");
  return `${workspace}:${user}`;
}

/** Slack refuses a longer message; the conversation keeps the whole reply. */
const MAX_REPLY = 11_000;
/** The longest text of one block of a card. */
const MAX_BLOCK = 3_000;

/** Text in blocks, cut at the ends of lines where it can be. */
function blocksOf(text: string): string[] {
  const blocks: string[] = [];
  let rest = text;
  while (rest.length > MAX_BLOCK) {
    const line = rest.lastIndexOf("\n", MAX_BLOCK);
    const end = line > 0 ? line : MAX_BLOCK;
    blocks.push(rest.slice(0, end));
    rest = rest.slice(end).replace(/^\n/, "");
  }
  return [...blocks, rest].filter((block) => block.trim());
}

/** The reply as Slack shows it: a card naming the tools when it used any. */
export function postable(text: string, tools: string[]): PostableMessage {
  const markdown = cut(text, MAX_REPLY)
    // <!channel> would notify everyone, whoever put it in the model's mouth.
    .replaceAll("<!", "< !");
  if (tools.length === 0) return { markdown };
  // A block takes Slack's own marks, not Markdown.
  const marked = new SlackFormatConverter().toResponseUrlText({ markdown });
  return Card({
    children: [
      ...blocksOf(marked).map((block) => CardText(block)),
      CardText(`Tools used: ${tools.join(", ")}`, { style: "muted" }),
    ],
  });
}

/** The text without the mention of the bot it may start with. */
async function withoutMention(thread: Thread, text: string): Promise<string> {
  const { botUserId, getUser } = thread.adapter;
  // The SDK writes a mention as the name it looked up, or else as the id.
  const bot = botUserId && (await getUser?.call(thread.adapter, botUserId));
  const mention = `@${bot ? bot.userName : botUserId}`;
  const said = text.trim();
  return said.startsWith(mention) ? said.slice(mention.length).trim() : said;
}

/** Answers one message in its thread. */
async function reply(thread: Thread, message: Message): Promise<void> {
  const from = { channel: "slack", address: addressOf(message) } as const;
  const { person, user } = await senderOf(from);
  const over = await overLimit(person);
  if (over) {
    if (over.notice) await thread.post(over.notice);
    return;
  }

  const text = await withoutMention(thread, message.text);
  // In a channel too: used at once, a code everyone can read is worth nothing.
  const linked = await linkCommand(from, text);
  if (linked) {
    await thread.post(linked);
    return;
  }
  if (!text) {
    await thread.post("Write your question as text, and I'll answer here.");
    return;
  }
  if (text.length > MAX_MESSAGE_LENGTH) {
    await thread.post(
      `That's too long for me. Keep a message under ${MAX_MESSAGE_LENGTH.toLocaleString("en-US")} characters.`,
    );
    return;
  }

  // In a channel shared with another company, its people read the reply too.
  const outsiders = thread.channelVisibility === "external" && !thread.isDM;
  const { fullName } = message.author;
  const turn = await answer({
    id: message.id,
    channel: "slack",
    // With several people in a thread, the model has to know who said what.
    text: thread.isDM ? text : `${fullName}: ${text}`,
    conversation: thread.id,
    owner: thread.id,
    user: outsiders ? undefined : user,
    // Memories are the person's own, so only a direct message uses them.
    person: thread.isDM ? person : undefined,
    caller: person,
    replyTo: `Slack, ${fullName} in ${thread.id}`,
    from: `slack:${from.address}`,
  });
  if (!turn) return;
  await thread.post(postable(turn.text, turn.tools));
  await turn.learn({ user: text, assistant: turn.text });
}

/**
 * Follows the thread and answers. The SDK hands over the newest of the
 * messages that waited, with the others beside it: each gets its own turn, as
 * each may have another author and role.
 */
async function handle(
  thread: Thread,
  message: Message,
  context?: MessageContext,
): Promise<void> {
  await thread.subscribe();
  for (const each of [...(context?.skipped ?? []), message]) {
    try {
      await reply(thread, each);
    } catch (error) {
      // The next one still gets its turn.
      logError("Could not answer in Slack", error);
      await thread
        .post("Something went wrong and I couldn't answer. Try again.")
        .catch((e: unknown) => logError("Could not post in Slack", e));
    }
  }
}

function build(botToken: string, signingSecret: string) {
  // Its warnings quote ids and names.
  const logger = new ConsoleLogger("error");
  const bot = new Chat({
    userName: customer.assistant,
    // The SDK would read the environment by itself without the keys.
    adapters: {
      slack: createSlackAdapter({ botToken, signingSecret, logger }),
    },
    state: chatState,
    // By default a message that arrives during a turn is dropped.
    concurrency: {
      strategy: "queue",
      maxQueueSize: 50,
      queueEntryTtlMs: 10 * 60 * 1000,
    },
    logger,
  });
  // A direct message counts as a mention until its thread is followed.
  bot.onNewMention(handle);
  bot.onSubscribedMessage(handle);
  return bot;
}
let bot: ReturnType<typeof build> | undefined;

const Payload = z.discriminatedUnion("type", [
  z.object({ type: z.literal("url_verification"), challenge: z.string() }),
  z.object({
    type: z.literal("event_callback"),
    event: z.looseObject({ type: z.string() }),
  }),
]);

/** A message written by a person: no edit, deletion, join or bot's message. */
const Written = z.object({
  type: z.enum(["app_mention", "message"]),
  subtype: z.enum(["file_share", "thread_broadcast"]).optional(),
  bot_id: z.undefined().optional(),
  user: z.string(),
  channel: z.string(),
  channel_type: z.string().optional(),
  thread_ts: z.string().optional(),
});

/**
 * Whether an event is for the bot: a mention, a direct message, or a message
 * in a thread it follows. Slack sends every message of a channel the bot is
 * in, and the SDK would keep the name of each author. A bot's message is never
 * for it, or 2 bots could answer each other forever.
 */
async function isForBot(event: unknown): Promise<boolean> {
  const { data } = Written.safeParse(event);
  if (!data) return false;
  if (data.type === "app_mention" || data.channel_type === "im") return true;
  return (
    data.thread_ts !== undefined &&
    (await chatState.isSubscribed(`slack:${data.channel}:${data.thread_ts}`))
  );
}

/**
 * Slack's request, checked, filtered and handed to the SDK. The answer goes
 * out in `waitUntil`, after the response, because Slack waits 3 seconds.
 */
export async function receiveSlack(
  request: Request,
  waitUntil: (task: Promise<unknown>) => void,
): Promise<Response> {
  if (!SLACK_BOT_TOKEN || !SLACK_SIGNING_SECRET) {
    return Response.json({ error: "Slack isn't set up." }, { status: 503 });
  }
  let body: string;
  try {
    body = await verifySlackRequest(request, {
      signingSecret: SLACK_SIGNING_SECRET,
    });
  } catch {
    return Response.json({ error: "Invalid signature." }, { status: 401 });
  }
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    json = undefined;
  }
  const payload = Payload.safeParse(json);
  if (!payload.success) {
    return Response.json({ error: "That isn't an event." }, { status: 400 });
  }
  if (
    payload.data.type === "event_callback" &&
    !(await isForBot(payload.data.event))
  ) {
    return new Response("ok");
  }
  bot ??= build(SLACK_BOT_TOKEN, SLACK_SIGNING_SECRET);
  const { method, headers, url } = request;
  return bot.webhooks.slack(new Request(url, { method, headers, body }), {
    waitUntil,
  });
}
