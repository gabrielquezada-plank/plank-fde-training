import {
  generateText,
  tool as sdkTool,
  type LanguageModel,
  type LanguageModelUsage,
  type ModelMessage,
  type ToolSet,
} from "ai";

import { runTool, type Tool, type ToolCall } from "@/lib/tools";

/** The most model calls one run makes, unless the caller sets its own. */
export const DEFAULT_STEPS = 15;

export type AgentLimits = {
  /** The most model calls the run makes. */
  steps?: number;
};

/** Why a run ended. dollars and time arrive with their limits. */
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
  /** The name of the tool that ends the task, such as write_report. */
  done: string;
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

/**
 * Runs a task to its end: asks the model, runs the tools it calls, hands back
 * the results and asks again, until the model answers in text or calls the
 * done tool, or a limit stops it. A run that stops early still returns what it
 * has so far. Unlike the chat's tool loop, which lives inside one turn, this
 * loop owns the whole task.
 *
 * A tool that throws, a tool the run was not given, or input the tool's
 * schema rejects comes back to the model as an error result, never as an
 * exception, so the model can read what went wrong and recover.
 */
export async function runAgent(run: AgentRun): Promise<AgentResult> {
  const maxSteps = run.limits?.steps ?? DEFAULT_STEPS;
  const tools = declare(run.tools);
  const messages: ModelMessage[] = [{ role: "user", content: run.task }];
  const calls: ToolCall[] = [];
  let usage = { inputTokens: 0, outputTokens: 0 };
  let text = "";
  let steps = 0;

  const result = (stopped: Stopped, done?: ToolCall): AgentResult => ({
    stopped,
    text,
    done,
    calls,
    messages,
    steps,
    usage,
  });

  while (steps < maxSteps) {
    const response = await generateText({
      model: run.model,
      system: run.system,
      messages,
      tools,
    });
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
      const call = await runTool(run.tools, toolCall.toolName, toolCall.input);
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

    const done = results.find((c) => c.name === run.done && !c.isError);
    if (done) return result("answered", done);
  }
  return result("steps");
}
