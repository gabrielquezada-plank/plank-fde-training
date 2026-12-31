import {
  convertToModelMessages,
  generateText,
  isStepCount,
  type StepResult,
  type SystemModelMessage,
  type ToolSet,
  type UIMessage,
} from "ai";

import type { Conversation } from "@/lib/caller";
import { CHANNEL_NOTES, CUSTOMER_NOTE } from "@/lib/channel-format";
import { via } from "@/lib/channel-model";
import { chatToolsFor, usable } from "@/lib/chat";
import {
  compact,
  fitContext,
  summaryNote,
  type Compacted,
} from "@/lib/context";
import { CONTEXT_BUDGET } from "@/lib/env";
import { addMessages, openConversation } from "@/lib/history";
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
  conversation,
  messages,
}: {
  /** The signed-in user, whose role sets the tools; the public without one. */
  user?: User;
  /** Whose memories these are; without one, nothing is read or kept. */
  person?: string;
  /** Whom the cost is charged to. */
  caller: string;
  /** Which conversation it is, and how to reach who writes. */
  conversation: Omit<Conversation, "messages">;
  /** Its messages, ending with the new one. */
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
  // What's about this person, channel and conversation changes between turns,
  // so it goes in its own message after the prompt, which every channel shares.
  const { channel } = conversation;
  const phone = channel === "sms" || channel === "whatsapp";
  const extra = [
    channel !== "web" && CHANNEL_NOTES[channel],
    phone && !user && CUSTOMER_NOTE,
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
      conversation: { ...conversation, messages },
    } satisfies TraceContext,
    /** The next conversation sees the new facts; this one does not. */
    learn: async (exchange: Exchange): Promise<void> => {
      if (person) await learn(person, caller, exchange, known);
    },
  };
}

/** The id of the assistant's answer to a message, in the conversation. */
export const answerId = (message: string) => `${message}:reply`;

/**
 * The turn's tool calls and their results, as the web keeps them: without them
 * the model reads its own "I filed it" as a claim, and files again. Slack's
 * threads are shared, so there only a hand-off is kept: another result may
 * hold what the next author can't read.
 */
function callsOf(
  steps: StepResult<ToolSet>[],
  channel: Conversation["channel"],
): UIMessage["parts"] {
  return steps.flatMap(({ content }) => {
    // An input that didn't fit its tool would make the message unusable.
    const invalid = new Set(
      content.flatMap((part) =>
        part.type === "tool-call" && part.invalid ? [part.toolCallId] : [],
      ),
    );
    const calls = content.flatMap((part): UIMessage["parts"] => {
      if (part.type !== "tool-result" && part.type !== "tool-error") return [];
      const { toolName, toolCallId, input } = part;
      if (invalid.has(toolCallId)) return [];
      if (channel === "slack" && toolName !== "hand_off") return [];
      const call = { type: `tool-${toolName}` as const, toolCallId, input };
      return [
        part.type === "tool-result"
          ? { ...call, state: "output-available", output: part.output }
          : {
              ...call,
              state: "output-error",
              errorText:
                part.error instanceof Error
                  ? part.error.message
                  : String(part.error),
            },
      ];
    });
    return calls.length > 0 ? [{ type: "step-start" }, ...calls] : [];
  });
}

/**
 * The turn of a channel that waits for the whole reply. It keeps the exchange
 * in the conversation, so running it again for the same message finds the
 * answer, pays for no other and returns undefined.
 */
export async function answer({
  id,
  channel,
  text,
  conversation,
  owner,
  replyTo,
  from,
  maxRetries,
  ...who
}: {
  /** The channel's id for the message. */
  id: string;
  text: string;
  conversation: string;
  /** Tries after a failed model call; 0 when the caller runs it again. */
  maxRetries?: number;
} & Omit<Conversation, "id" | "messages"> &
  Pick<Parameters<typeof prepare>[0], "user" | "person" | "caller">) {
  const copy = (await openConversation(conversation, owner)) ?? [];
  if (copy.some((message) => message.id === answerId(id))) return undefined;
  const question = via(channel, {
    id,
    role: "user",
    parts: [{ type: "text", text }],
  });
  const before = await usable(copy, chatToolsFor(who.user?.role));
  const turn = await prepare({
    ...who,
    conversation: { id: conversation, owner, channel, replyTo, from },
    messages: [...before.filter((message) => message.id !== id), question],
  });
  const result = await withTrace(turn.trace, () =>
    generateText({ ...turn.settings, maxRetries }),
  );
  const reply =
    result.text.trim() || "I couldn't answer that. Try asking another way.";
  await addMessages(conversation, owner, channel, [
    question,
    {
      id: answerId(id),
      role: "assistant",
      parts: [
        ...callsOf(result.steps, channel),
        { type: "step-start" },
        { type: "text", text: reply },
      ],
    },
  ]);
  const calls = result.steps.flatMap((step) => step.toolCalls);
  return {
    text: reply,
    /** The tools it called, each once. */
    tools: [...new Set(calls.map(({ toolName }) => toolName))],
    learn: turn.learn,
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
