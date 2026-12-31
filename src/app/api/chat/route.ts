import {
  createUIMessageStreamResponse,
  generateId,
  safeValidateUIMessages,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { after } from "next/server";
import type { ZodError } from "zod";

import {
  GetRequest,
  MAX_MESSAGE_LENGTH,
  MODEL_UNREACHABLE,
  PostRequest,
  type BadRequest,
  type GetResponse,
} from "@/app/api/chat/types";
import { prepare } from "@/lib/assistant";
import { userOf } from "@/lib/auth";
import { unsaved } from "@/lib/channel-model";
import { chatToolsFor, usable, withOffered } from "@/lib/chat";
import { addMessages, openConversation, readConversation } from "@/lib/history";
import { personOf } from "@/lib/memory-owner";
import {
  addressOf,
  CHAT_BURST,
  callerKey,
  rateLimited,
  userKey,
} from "@/lib/rate-limit";
import { logError } from "@/lib/redact";
import { startReply } from "@/lib/resumable";
import { withTrace } from "@/lib/tracing";
import { visitorId } from "@/lib/visitor";

// A tool loop on the large model can outlast the platform's default limit;
// this raises it for this route, up to the plan's ceiling. The route runs on
// the Node.js runtime, the default, which the SDKs and the database need.
export const maxDuration = 60;

/** The text of a message's text parts, joined. */
const textOf = (message: UIMessage) =>
  message.parts
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n")
    .trim();

const badRequest = (issues: BadRequest["issues"]) =>
  Response.json({ issues } satisfies BadRequest, { status: 400 });

const invalid = (error: ZodError) =>
  badRequest(
    error.issues.map(({ code, path, message }) => ({
      code,
      path: path.map((p) => (typeof p === "symbol" ? String(p) : p)),
      message,
    })),
  );

export async function GET(request: Request) {
  const query = GetRequest.safeParse(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  if (!query.success) return invalid(query.error);
  const person = await personOf(request.headers);
  const messages = person && (await readConversation(query.data.id, person));
  // Someone else's conversation is one that doesn't exist.
  if (!messages) return new Response(null, { status: 404 });
  return Response.json({ messages } satisfies GetResponse);
}

export async function POST(request: Request) {
  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return badRequest([
      {
        code: "invalid_json",
        path: [],
        message: "The body must be valid JSON.",
      },
    ]);
  }

  const envelope = PostRequest.safeParse(input);
  if (!envelope.success) return invalid(envelope.error);

  // Without a user, or with a key that proves nobody, it's the public chat.
  const user = await userOf(request.headers);
  const tools = chatToolsFor(user?.role);
  const messages = await safeValidateUIMessages({
    messages: withOffered(envelope.data.messages, tools),
    tools,
  });
  if (!messages.success) {
    return badRequest([
      {
        code: "invalid_messages",
        path: ["messages"],
        message: messages.error.message,
      },
    ]);
  }

  // The person's own messages are capped; WorkBot's replies, sent back as
  // history, are not.
  for (const [i, message] of messages.data.entries()) {
    if (message.role !== "user") continue;
    for (const [j, part] of message.parts.entries()) {
      if (part.type === "text" && part.text.length > MAX_MESSAGE_LENGTH) {
        return badRequest([
          {
            code: "too_big",
            path: ["messages", i, "parts", j, "text"],
            message: `A message can be at most ${MAX_MESSAGE_LENGTH.toLocaleString("en-US")} characters.`,
          },
        ]);
      }
    }
  }

  // Checked before any model call, so a refused request costs nothing.
  // The hour's limit, then the 5-minute one for bursts.
  const limited =
    (await rateLimited(request)) ?? (await rateLimited(request, CHAT_BURST));
  if (limited) return limited;

  // The conversation and the memories follow the user, or else the browser. A
  // caller with neither, such as a script, has nothing read or kept, and is
  // charged by its address.
  const person = user ? userKey(user) : await visitorId();
  const caller = person ?? (await callerKey(request));

  // The server's copy is the conversation, so turns taken on another channel
  // are in it; what it lacks, such as a turn whose save failed or a reply that
  // was stopped, comes from the browser. The new message is always the last.
  // Without a copy, or with someone else's id, the browser's is all there is.
  const { id } = envelope.data;
  const question = messages.data.at(-1)!;
  let copy: UIMessage[] | undefined;
  if (person) {
    try {
      copy = await openConversation(id, person);
    } catch (error) {
      logError("Could not read the conversation", error);
    }
  }
  const fresh = unsaved(copy ?? [], messages.data.slice(0, -1));
  const before = (await usable(copy ?? [], tools)).filter(
    (message) => message.id !== question.id,
  );
  // The browser and the server hold the reply under one id, so that the next
  // turn finds it in both, and a stop names the reply it means.
  const replyId = generateId();
  const reply = person ? startReply(replyId, id, person) : undefined;
  const turn = await prepare({
    user,
    person,
    caller,
    conversation: {
      id,
      owner: caller,
      channel: "web",
      replyTo: user && `${user.name}, signed in on the web`,
      from: user ? undefined : addressOf(request.headers),
    },
    messages: [...before, ...fresh, question],
  }).catch(async (error) => {
    await reply?.end();
    throw error;
  });

  const result = withTrace(turn.trace, () =>
    streamText({
      ...turn.settings,
      abortSignal: reply?.signal,
      // The default logs the error whole, with the request it carries.
      onError: ({ error }) => logError("chat:", error),
    }),
  );

  let completed: UIMessage | undefined;
  /** Follows the reply to its end, also when the browser has left it. */
  async function finish(stream: ReadableStream<string>) {
    await reply?.record(stream);
    if (completed && copy && person) {
      try {
        await addMessages(id, person, "web", [...fresh, question, completed]);
      } catch (error) {
        // The browser still has the turn, and sends it with the next.
        logError("Could not save the conversation", error);
      }
    }
    // Only now, so that a page told there is no reply finds it saved.
    await Promise.all([
      reply?.end(),
      completed &&
        turn.learn({ user: textOf(question), assistant: textOf(completed) }),
    ]);
  }

  return createUIMessageStreamResponse({
    // A copy of the stream, so none of this adds to the reply's latency.
    consumeSseStream: person
      ? ({ stream }) => after(finish(stream))
      : undefined,
    stream: toUIMessageStream({
      stream: result.stream,
      tools,
      generateMessageId: () => replyId,
      // By default the browser would read "An error occurred."; it gets one
      // sentence, and the provider's message stays in the trace.
      onError: () => MODEL_UNREACHABLE,
      onEnd: ({ responseMessage, outcome, finishReason }) => {
        // A turn that failed or was stopped saves nothing. A model that breaks
        // off mid-reply counts as completed, with "error" as its reason.
        if (outcome.status !== "completed" || finishReason === "error") return;
        completed = responseMessage;
      },
    }),
  });
}
