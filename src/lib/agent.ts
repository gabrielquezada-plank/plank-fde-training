import {
  generateText,
  tool as sdkTool,
  type LanguageModel,
  type LanguageModelUsage,
  type ModelMessage,
  type ToolSet,
} from "ai";

import { priceOf } from "@/lib/providers";
import { type Tool } from "@/lib/tool";
import { runTool, type ToolCall } from "@/lib/tools";

/** Each run's limits, unless the caller sets its own. */
export const DEFAULT_LIMITS = { steps: 15, dollars: 0.5, seconds: 120 };

export type AgentLimits = {
  /** The most model calls the run makes. */
  steps?: number;
  /** The most the run may spend, priced by the model's published rates. */
  dollars?: number;
  /** The longest the run may take, from its start, in seconds. */
  seconds?: number;
};

/** Why a run ended. */
export type Stopped = "answered" | "steps" | "dollars" | "time";

/** What a run reports as it happens, so a caller can show it live. */
export type AgentEvents = {
  /** The model's words between tool calls. */
  thought?(text: string): void;
  /** Each tool call with its input, its result and whether it failed. */
  tool?(call: ToolCall): void;
};

export type AgentRun = {
  model: LanguageModel;
  system: string;
  /** The task, sent as the first user message. */
  task: string;
  tools: Tool[];
  /**
   * The name of the tool that ends the task, such as write_report. Without
   * one, the run ends when the model answers in text.
   */
  done?: string;
  limits?: AgentLimits;
  on?: AgentEvents;
};

export type AgentResult = {
  stopped: Stopped;
  /** The model's last words: its answer, or what it said before stopping. */
  text: string;
  /** The done tool's call, when the run ended with it. */
  done?: ToolCall;
  /** Every tool call, in order. */
  calls: ToolCall[];
  /** The whole conversation, the task first. */
  messages: ModelMessage[];
  /** How many model calls the run made. */
  steps: number;
  usage: { inputTokens: number; outputTokens: number };
  /**
   * What the run spent in dollars, or undefined when the model has no
   * published price: its cost is unknown, so the dollar limit can't apply.
   */
  cost: number | undefined;
};

/**
 * The tools as the AI SDK declares them to the model, without execute, so
 * the SDK never runs them: the loop runs each call itself through runTool.
 */
function declare(tools: Tool[]): ToolSet {
  return Object.fromEntries(
    tools.map((t) => [
      t.name,
      sdkTool({ description: t.description, inputSchema: t.input }),
    ]),
  );
}

const add = (
  total: AgentResult["usage"],
  usage: LanguageModelUsage,
): AgentResult["usage"] => ({
  inputTokens: total.inputTokens + (usage.inputTokens ?? 0),
  outputTokens: total.outputTokens + (usage.outputTokens ?? 0),
});

/** A promise's value, or undefined when the time left runs out first. */
async function beforeDeadline<T>(
  work: Promise<T>,
  ms: number,
): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeUp = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), Math.max(0, ms));
  });
  try {
    return await Promise.race([work, timeUp]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Runs a task to its end: asks the model, runs the tools it calls, hands back
 * the results and asks again, until the model answers in text or calls the
 * done tool. Unlike the chat's tool loop, which lives inside one turn, this
 * loop owns the whole task, so it has limits on steps, dollars and time, and
 * each one ends the run with what it has so far.
 *
 * A tool that throws, a tool the run was not given, or input the tool's
 * schema rejects comes back to the model as an error result, never as an
 * exception, so the model can read what went wrong and recover.
 */
export async function runAgent(run: AgentRun): Promise<AgentResult> {
  const limits = { ...DEFAULT_LIMITS, ...run.limits };
  const deadline = Date.now() + limits.seconds * 1000;
  const remaining = () => deadline - Date.now();
  const price = priceOf(
    typeof run.model === "string" ? run.model : run.model.modelId,
  );
  const tools = declare(run.tools);
  const messages: ModelMessage[] = [{ role: "user", content: run.task }];
  const calls: ToolCall[] = [];
  let usage = { inputTokens: 0, outputTokens: 0 };
  let text = "";
  let steps = 0;

  const cost = () =>
    price &&
    (usage.inputTokens * price.input + usage.outputTokens * price.output) /
      1_000_000;
  const result = (stopped: Stopped, done?: ToolCall): AgentResult => ({
    stopped,
    text,
    done,
    calls,
    messages,
    steps,
    usage,
    cost: cost(),
  });

  // Time is enforced in 3 places: the clock is checked before each call, the
  // model call is aborted at the deadline (and raced against it), and each
  // tool call is raced against the time left.
  while (true) {
    if (steps >= limits.steps) return result("steps");
    if (remaining() <= 0) return result("time");
    if ((cost() ?? 0) >= limits.dollars) return result("dollars");

    // The signal cancels the request; the race returns at the deadline even
    // if a model ignores the signal.
    const signal = AbortSignal.timeout(remaining());
    let response;
    try {
      response = await beforeDeadline(
        generateText({
          model: run.model,
          system: run.system,
          messages,
          tools,
          abortSignal: signal,
        }),
        remaining(),
      );
    } catch (error) {
      if (signal.aborted) return result("time");
      throw error;
    }
    if (!response) return result("time");
    steps += 1;
    usage = add(usage, response.usage);
    // The SDK writes its own error results for an unknown tool or invalid
    // input; drop them, so every result comes from runTool, in one message.
    messages.push(
      ...response.responseMessages.filter((message) => message.role !== "tool"),
    );
    text = response.text.trim();

    // Text with no tool call is the model's answer.
    if (response.toolCalls.length === 0) return result("answered");
    if (text) run.on?.thought?.(text);

    // Run every call, then send all the results back in one tool message.
    const results: ToolCall[] = [];
    for (const toolCall of response.toolCalls) {
      const call = await beforeDeadline(
        runTool(run.tools, toolCall.toolName, toolCall.input),
        remaining(),
      );
      if (!call) return result("time");
      results.push(call);
      calls.push(call);
      run.on?.tool?.(call);
    }
    messages.push({
      role: "tool",
      content: response.toolCalls.map((toolCall, i) => ({
        type: "tool-result" as const,
        toolCallId: toolCall.toolCallId,
        toolName: toolCall.toolName,
        output: results[i].isError
          ? { type: "error-text" as const, value: results[i].result }
          : { type: "text" as const, value: results[i].result },
      })),
    });

    const done =
      run.done === undefined
        ? undefined
        : results.find((c) => c.name === run.done && !c.isError);
    if (done) return result("answered", done);
  }
}
