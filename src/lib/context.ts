import {
  generateText,
  getToolName,
  isToolUIPart,
  type LanguageModel,
  type UIMessage,
} from "ai";

/*
 * Keeps one conversation within a token budget. Before each reply, a history
 * over the budget keeps its first message and the newest ones that fit; the
 * small model summarizes the part in between, and the instructions carry the
 * summary. Within budget nothing changes and no model is called.
 */

/** Characters per token, for an offline estimate. */
const CHARS_PER_TOKEN = 4;
/** How much of one tool result the summarizer sees. */
const TOOL_RESULT_CHARS = 500;
/** The most the summarizer reads, in tokens. */
const TRANSCRIPT_BUDGET = 24_000;

/**
 * A message's size in tokens, estimated from its characters. Every part
 * counts, tool inputs and results included.
 */
export function sizeOf(message: UIMessage): number {
  return Math.ceil(JSON.stringify(message.parts).length / CHARS_PER_TOKEN);
}

export type Fitted = { kept: UIMessage[]; dropped: UIMessage[] };

/**
 * Fits messages to a budget. Within it, everything is kept. Over it, the
 * first message stays, then the walk goes back from the newest message and
 * keeps as many as fit; the rest is handed back as dropped. The kept part
 * starts at a person's message, so the cut falls between turns, and a tool
 * call and its result share one message, so they are never split. The newest
 * message is always kept, even if it alone is over the budget.
 */
export function fitContext(messages: UIMessage[], budget: number): Fitted {
  const total = messages.reduce((sum, m) => sum + sizeOf(m), 0);
  if (total <= budget || messages.length <= 2) {
    return { kept: messages, dropped: [] };
  }

  const [first, ...rest] = messages;
  let room = budget - sizeOf(first);
  let start = rest.length;
  while (start > 0 && sizeOf(rest[start - 1]) <= room) {
    room -= sizeOf(rest[start - 1]);
    start -= 1;
  }
  if (start === rest.length) start = rest.length - 1;
  // Start the kept part at a person's message, so no reply loses its question.
  while (start < rest.length - 1 && rest[start].role !== "user") start += 1;

  return { kept: [first, ...rest.slice(start)], dropped: rest.slice(0, start) };
}

const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max)}…` : text;

/** One message as transcript lines, with each tool result cut short. */
function linesOf(message: UIMessage): string[] {
  const who = message.role === "user" ? "Person" : "WorkBot";
  return message.parts.flatMap((part) => {
    if (part.type === "text") return [`${who}: ${part.text}`];
    if (isToolUIPart(part)) {
      const result =
        part.state === "output-available"
          ? JSON.stringify(part.output)
          : part.state === "output-error"
            ? `error: ${part.errorText}`
            : "no result";
      return [
        `WorkBot used ${getToolName(part)} with ${JSON.stringify(part.input ?? {})}: ${clip(result, TOOL_RESULT_CHARS)}`,
      ];
    }
    return [];
  });
}

/**
 * The dropped messages as a transcript for the summarizer. Over its own
 * budget, it keeps the newest part and says the rest was omitted.
 */
export function transcriptOf(messages: UIMessage[]): string {
  const text = messages.flatMap(linesOf).join("\n");
  const max = TRANSCRIPT_BUDGET * CHARS_PER_TOKEN;
  if (text.length <= max) return text;
  return `[Earlier messages omitted.]\n${text.slice(-max)}`;
}

/** Asks the small model for a summary of dropped messages, under 150 words. */
export async function summarize(
  model: LanguageModel,
  dropped: UIMessage[],
): Promise<string> {
  const { text } = await generateText({
    model,
    system:
      "You summarize the middle of a conversation between a person and WorkBot, a company's workplace assistant, so WorkBot can continue it. In under 150 words, keep what the person asked and decided, the facts WorkBot and its tools found, numbers, names and anything still open. Write plain prose, with no heading.",
    prompt: transcriptOf(dropped),
  });
  return text.trim();
}

export type Compacted = { messages: UIMessage[]; summary?: string };

/**
 * Fits messages to the budget and summarizes what was dropped. Within the
 * budget it returns the messages as they are and calls no model.
 */
export async function compact(
  model: LanguageModel,
  messages: UIMessage[],
  budget: number,
): Promise<Compacted> {
  const { kept, dropped } = fitContext(messages, budget);
  if (dropped.length === 0) return { messages: kept };
  return { messages: kept, summary: await summarize(model, dropped) };
}

/** The line the instructions get when part of the conversation was summarized. */
export function summaryNote(summary: string): string {
  return `Earlier in this conversation: ${summary}\n(This is your own summary of messages no longer shown, not the person's words.)`;
}
