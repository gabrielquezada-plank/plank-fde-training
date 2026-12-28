import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  safeValidateUIMessages,
  streamText,
  type SystemModelMessage,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { after } from "next/server";

import {
  MAX_MESSAGE_LENGTH,
  MODEL_UNREACHABLE,
  PostRequest,
  type BadRequest,
} from "@/app/api/chat/types";
import { logError } from "@/lib/redact";
import { MAX_ROUNDS } from "@/lib/providers";
import { modelFor } from "@/lib/routing";
import { userOf } from "@/lib/auth";
import { chatToolsFor, withOffered } from "@/lib/chat";
import {
  extractMemories,
  listMemories,
  memoryNote,
  recentMemories,
  remember,
} from "@/lib/memory";
import {
  compact,
  fitContext,
  summaryNote,
  type Compacted,
} from "@/lib/context";
import { CONTEXT_BUDGET } from "@/lib/env";
import { promptOf } from "@/lib/prompts";
import { CHAT_BURST, callerKey, rateLimited, userKey } from "@/lib/rate-limit";
import { PROMPT_NAME, SYSTEM_PROMPT } from "@/lib/system-prompt";
import { withTrace } from "@/lib/tracing";
import { visitorId } from "@/lib/visitor";

// A tool loop on the large model can outlast the platform's default limit;
// this raises it for this route, up to the plan's ceiling. The route runs on
// the Node.js runtime, the default, which the SDKs and the database need.
export const maxDuration = 60;

/** The text of a message's text parts, joined. */
const textOf = (message: UIMessage | undefined) =>
  (message?.parts ?? [])
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n")
    .trim();

const badRequest = (issues: BadRequest["issues"]) =>
  Response.json({ issues } satisfies BadRequest, { status: 400 });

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
  if (!envelope.success) {
    return badRequest(
      envelope.error.issues.map(({ code, path, message }) => ({
        code,
        path: path.map((p) => (typeof p === "symbol" ? String(p) : p)),
        message,
      })),
    );
  }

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

  // Memory follows the user, or else the browser. A caller with neither, such
  // as a script, has nothing read or kept, and is charged by its address.
  const owner = user ? userKey(user) : await visitorId();
  const caller = owner ?? (await callerKey(request));
  // The most recent memories only, so the prompt stays small.
  // Memory must never break the chat: when it can't be read, answer without it.
  let known: Awaited<ReturnType<typeof listMemories>> = [];
  if (owner) {
    try {
      known = recentMemories(await listMemories(owner));
    } catch (error) {
      console.error("Could not read the memories", error);
    }
  }
  const note = memoryNote(known);

  // Over the budget, send the first message and the newest that fit, and
  // carry a summary of the rest in the instructions.
  let context: Compacted;
  try {
    context = await withTrace({ caller, name: "summary" }, () =>
      compact(modelFor("summarize"), messages.data, CONTEXT_BUDGET),
    );
  } catch (error) {
    // A failed summary must not break the chat: answer from what fits.
    logError("Could not summarize the conversation", error);
    context = {
      messages: fitContext(messages.data, CONTEXT_BUDGET).kept,
    };
  }
  // The version of the prompt this caller gets, seeded from the code on the
  // first request.
  const prompt = await promptOf(PROMPT_NAME, caller, SYSTEM_PROMPT);
  // What's about this person and this conversation changes on every turn,
  // so it goes in its own message after the prompt.
  const extra = [note, context.summary && summaryNote(context.summary)]
    .filter(Boolean)
    .join("\n\n");
  const system: SystemModelMessage[] = [
    // The prompt is the same on every turn: the end of the prefix (the tools
    // and this message) that the API caches.
    {
      role: "system",
      content: prompt.text,
      providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } },
    },
    // Only with something to say: the API rejects an empty text block.
    ...(extra ? [{ role: "system" as const, content: extra }] : []),
  ];

  const modelMessages = await convertToModelMessages(context.messages);
  // Every round of the tool loop starts inside the trace and keeps it.
  // The role goes with it, for every tool to check, and the user, for their
  // own token at GitHub.
  const trace = {
    caller,
    name: "chat",
    prompt: prompt.label,
    role: user?.role,
    userId: user?.id,
  };
  const result = withTrace(trace, () =>
    streamText({
      model: modelFor("chat"),
      system,
      messages: modelMessages,
      tools,
      // The same 8 rounds as the terminal's tool loop.
      stopWhen: isStepCount(MAX_ROUNDS),
      // The default logs the error whole, with the request it carries.
      onError: ({ error }) => logError("chat:", error),
    }),
  );

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      tools,
      // By default the browser would read "An error occurred."; it gets one
      // sentence, and the provider's message stays in the trace.
      onError: () => MODEL_UNREACHABLE,
      onEnd: ({ responseMessage, isAborted }) => {
        const user = textOf(
          messages.data.findLast((message) => message.role === "user"),
        );
        const assistant = textOf(responseMessage);
        if (!owner || isAborted || !user || !assistant) return;
        // After the reply has gone out, so it adds nothing to its latency.
        // The next conversation sees the new facts; this one does not.
        after(async () => {
          try {
            const facts = await withTrace({ caller, name: "memory" }, () =>
              extractMemories(modelFor("extract"), { user, assistant }, known),
            );
            await remember(owner, facts);
          } catch (error) {
            // Memory must never break the chat.
            logError("Could not extract memories", error);
          }
        });
      },
    }),
  });
}
