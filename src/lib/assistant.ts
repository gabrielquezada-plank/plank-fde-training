import {
  convertToModelMessages,
  isStepCount,
  type SystemModelMessage,
  type UIMessage,
} from "ai";

import { chatToolsFor } from "@/lib/chat";
import {
  compact,
  fitContext,
  summaryNote,
  type Compacted,
} from "@/lib/context";
import { CONTEXT_BUDGET } from "@/lib/env";
import {
  type Exchange,
  extractMemories,
  listMemories,
  memoryNote,
  recentMemories,
  remember,
} from "@/lib/memory";
import { promptOf } from "@/lib/prompts";
import { MAX_ROUNDS } from "@/lib/providers";
import { logError } from "@/lib/redact";
import type { User } from "@/lib/roles";
import { modelFor } from "@/lib/routing";
import { PROMPT_NAME, SYSTEM_PROMPT } from "@/lib/system-prompt";
import { type TraceContext, withTrace } from "@/lib/tracing";

/**
 * One turn of the assistant, the same on every channel: one message in, one
 * reply out. `settings` goes to streamText for a channel that streams, or to
 * generateText for one that waits. Call it inside withTrace(trace), which
 * every round of the tool loop keeps: the tools check the role in it. After
 * the reply, `learn` keeps what it told about the person.
 */
export async function prepare({
  user,
  person,
  caller,
  messages,
}: {
  /** The signed-in user, whose role sets the tools; the public without one. */
  user?: User;
  /** Whose memories these are; without one, nothing is read or kept. */
  person?: string;
  /** Whom the cost is charged to. */
  caller: string;
  /** The conversation, ending with the new message. */
  messages: UIMessage[];
}) {
  // The most recent memories only, so the prompt stays small.
  // Memory must never break the chat: when it can't be read, answer without it.
  let known: Awaited<ReturnType<typeof listMemories>> = [];
  if (person) {
    try {
      known = recentMemories(await listMemories(person));
    } catch (error) {
      console.error("Could not read the memories", error);
    }
  }

  // Over the budget, send the first message and the newest that fit, and
  // carry a summary of the rest in the instructions.
  let context: Compacted;
  try {
    context = await withTrace({ caller, name: "summary" }, () =>
      compact(modelFor("summarize"), messages, CONTEXT_BUDGET),
    );
  } catch (error) {
    // A failed summary must not break the chat: answer from what fits.
    logError("Could not summarize the conversation", error);
    context = { messages: fitContext(messages, CONTEXT_BUDGET).kept };
  }
  // The version of the prompt this caller gets, seeded from the code on the
  // first request.
  const prompt = await promptOf(PROMPT_NAME, caller, SYSTEM_PROMPT);
  // What's about this person and this conversation changes on every turn,
  // so it goes in its own message after the prompt.
  const extra = [
    memoryNote(known),
    context.summary && summaryNote(context.summary),
  ]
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

  return {
    settings: {
      model: modelFor("chat"),
      system,
      // A reply stopped in the middle of a tool call holds a call with no
      // result, which the API refuses.
      messages: await convertToModelMessages(context.messages, {
        ignoreIncompleteToolCalls: true,
      }),
      tools: chatToolsFor(user?.role),
      // The same 8 rounds as the terminal's tool loop.
      stopWhen: isStepCount(MAX_ROUNDS),
    },
    // The role is for every tool to check, and the user for their own token
    // at GitHub.
    trace: {
      caller,
      name: "chat",
      prompt: prompt.label,
      role: user?.role,
      userId: user?.id,
    } satisfies TraceContext,
    /** The next conversation sees the new facts; this one does not. */
    learn: async (exchange: Exchange): Promise<void> => {
      if (person) await learn(person, caller, exchange, known);
    },
  };
}

/** Keeps what an exchange told about the person, besides what is `known`. */
export async function learn(
  person: string,
  caller: string,
  exchange: Exchange,
  known?: Awaited<ReturnType<typeof listMemories>>,
): Promise<void> {
  if (!exchange.user || !exchange.assistant) return;
  try {
    const before = known ?? recentMemories(await listMemories(person));
    const facts = await withTrace({ caller, name: "memory" }, () =>
      extractMemories(modelFor("extract"), exchange, before),
    );
    await remember(person, facts);
  } catch (error) {
    // Memory must never break the chat.
    logError("Could not extract memories", error);
  }
}
