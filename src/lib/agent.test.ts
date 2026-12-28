import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { runAgent } from "@/lib/agent";
import { priceOf } from "@/lib/providers";
import { tool } from "@/lib/tool";
import { type ToolCall } from "@/lib/tools";

type Step =
  | { text: string }
  | { text?: string; calls: { name: string; input: unknown }[] };

/** A model that answers from a script, one step per call. */
function scriptedModel(script: Step[]) {
  let step = 0;
  return new MockLanguageModelV4({
    doGenerate: async () => {
      const next = script[step++];
      const calls = "calls" in next ? next.calls : [];
      return {
        content: [
          ...(next.text ? [{ type: "text" as const, text: next.text }] : []),
          ...calls.map((call, i) => ({
            type: "tool-call" as const,
            toolCallId: `call-${step}-${i}`,
            toolName: call.name,
            input: JSON.stringify(call.input),
          })),
        ],
        finishReason: {
          unified: calls.length ? ("tool-calls" as const) : ("stop" as const),
          raw: undefined,
        },
        usage: {
          inputTokens: {
            total: 10,
            noCache: 10,
            cacheRead: undefined,
            cacheWrite: undefined,
          },
          outputTokens: { total: 5, text: 5, reasoning: undefined },
        },
        warnings: [],
      };
    },
  });
}

const lookup = tool({
  name: "lookup",
  access: "public",
  description: "Looks up a word.",
  input: z.object({ word: z.string() }),
  run: ({ word }) => `${word} means a small thing.`,
});

const broken = tool({
  name: "broken",
  access: "public",
  description: "Always fails.",
  input: z.object({}),
  run: () => {
    throw new Error("The archive is offline.");
  },
});

const report = tool({
  name: "write_report",
  access: "public",
  description: "Ends the task with a report.",
  input: z.object({ report: z.string() }),
  run: ({ report }) => `Report saved: ${report}`,
});

/** The tool results the model received in its prompt on a given call. */
function toolResults(model: MockLanguageModelV4, call: number) {
  return model.doGenerateCalls[call].prompt
    .filter((message) => message.role === "tool")
    .flatMap((message) => message.content);
}

describe("runAgent", () => {
  it("runs a tool, hands its result to the next call, and ends with the done tool", async () => {
    const model = scriptedModel([
      {
        text: "I'll look the word up.",
        calls: [{ name: "lookup", input: { word: "mote" } }],
      },
      {
        calls: [
          { name: "write_report", input: { report: "A mote is small." } },
        ],
      },
    ]);
    const thoughts: string[] = [];
    const seen: ToolCall[] = [];

    const result = await runAgent({
      model,
      system: "You investigate words.",
      task: "What is a mote?",
      tools: [lookup, report],
      done: "write_report",
      on: { thought: (t) => thoughts.push(t), tool: (c) => seen.push(c) },
    });

    expect(result.stopped).toBe("answered");
    expect(result.steps).toBe(2);
    expect(result.done).toMatchObject({
      name: "write_report",
      input: { report: "A mote is small." },
      isError: false,
    });
    // The second call's prompt holds the lookup's result, tied to its call.
    expect(toolResults(model, 1)).toEqual([
      expect.objectContaining({
        type: "tool-result",
        toolCallId: "call-1-0",
        toolName: "lookup",
        output: { type: "text", value: "mote means a small thing." },
      }),
    ]);
    expect(thoughts).toEqual(["I'll look the word up."]);
    expect(seen.map((c) => c.name)).toEqual(["lookup", "write_report"]);
    expect(result.usage).toEqual({ inputTokens: 20, outputTokens: 10 });
  });

  it("sends a failing tool back as an error and keeps going", async () => {
    const model = scriptedModel([
      { calls: [{ name: "broken", input: {} }] },
      { calls: [{ name: "lookup", input: { word: "mote" } }] },
      { text: "A mote is a small thing." },
    ]);

    const result = await runAgent({
      model,
      system: "",
      task: "What is a mote?",
      tools: [broken, lookup, report],
      done: "write_report",
    });

    expect(toolResults(model, 1)).toEqual([
      expect.objectContaining({
        toolName: "broken",
        output: { type: "error-text", value: "The archive is offline." },
      }),
    ]);
    expect(result.calls.map((c) => [c.name, c.isError])).toEqual([
      ["broken", true],
      ["lookup", false],
    ]);
    // Text without the done tool also ends the run.
    expect(result).toMatchObject({
      stopped: "answered",
      text: "A mote is a small thing.",
      steps: 3,
      done: undefined,
    });
  });

  it("answers an unknown tool or invalid input with an error result, not an exception", async () => {
    const model = scriptedModel([
      {
        calls: [
          { name: "delete_everything", input: {} },
          { name: "lookup", input: { word: 42 } },
        ],
      },
      { text: "Done." },
    ]);

    await runAgent({
      model,
      system: "",
      task: "Go.",
      tools: [lookup],
      done: "write_report",
    });

    // One result per call, all from runTool, none duplicated by the SDK.
    expect(toolResults(model, 1)).toHaveLength(2);
    const [unknown, invalid] = toolResults(model, 1);
    expect(unknown).toMatchObject({
      output: { type: "error-text", value: "Unknown tool: delete_everything." },
    });
    expect(invalid).toMatchObject({ output: { type: "error-text" } });
  });

  it("stops at the step limit with what it has so far", async () => {
    const model = scriptedModel(
      Array.from({ length: 5 }, () => ({
        calls: [{ name: "lookup", input: { word: "mote" } }],
      })),
    );

    const result = await runAgent({
      model,
      system: "",
      task: "Keep looking.",
      tools: [lookup],
      done: "write_report",
      limits: { steps: 3 },
    });

    expect(result.stopped).toBe("steps");
    expect(result.steps).toBe(3);
    expect(model.doGenerateCalls).toHaveLength(3);
    expect(result.calls).toHaveLength(3);
  });
});

/** A model that calls lookup every step and reports large usage. */
function loopingModel(modelId: string, delayMs = 0) {
  return new MockLanguageModelV4({
    modelId,
    doGenerate: async ({ abortSignal }) => {
      if (delayMs) {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(resolve, delayMs);
          abortSignal?.addEventListener("abort", () => {
            clearTimeout(timer);
            reject(abortSignal.reason);
          });
        });
      }
      return {
        content: [
          {
            type: "tool-call" as const,
            toolCallId: `call-${Math.random()}`,
            toolName: "lookup",
            input: JSON.stringify({ word: "mote" }),
          },
        ],
        finishReason: { unified: "tool-calls" as const, raw: undefined },
        // 100,000 in and 10,000 out: $0.015 a call at Haiku's prices.
        usage: {
          inputTokens: {
            total: 100_000,
            noCache: 100_000,
            cacheRead: undefined,
            cacheWrite: undefined,
          },
          outputTokens: { total: 10_000, text: 10_000, reasoning: undefined },
        },
        warnings: [],
      };
    },
  });
}

describe("priceOf", () => {
  it("finds a model's published price, and nothing for an unpriced model", () => {
    expect(priceOf("claude-haiku-5-5")).toEqual({
      input: 0.1,
      output: 0.5,
      cacheRead: 0.01,
      cacheWrite: 0.125,
    });
    expect(priceOf("mock-model-id")).toBeUndefined();
  });
});

describe("runAgent's limits", () => {
  const base = {
    system: "",
    task: "Keep looking.",
    tools: [lookup],
    done: "write_report",
  };

  it("stops once the spend reaches the dollar limit, with the cost so far", async () => {
    const result = await runAgent({
      ...base,
      model: loopingModel("claude-haiku-5-5"),
      limits: { dollars: 0.04 },
    });
    // $0.015 a call: after 3 calls the total, $0.045, is over $0.04.
    expect(result).toMatchObject({ stopped: "dollars", steps: 3 });
    expect(result.cost).toBeCloseTo(0.045);
    expect(result.calls).toHaveLength(3);
  });

  it("can't apply a dollar limit to an unpriced model, and says its cost is unknown", async () => {
    const result = await runAgent({
      ...base,
      model: loopingModel("mock-model-id"),
      limits: { dollars: 0.000001, steps: 2 },
    });
    expect(result).toMatchObject({ stopped: "steps", cost: undefined });
  });

  it("aborts a slow model call at the deadline", async () => {
    const started = Date.now();
    const result = await runAgent({
      ...base,
      model: loopingModel("claude-haiku-5-5", 5_000),
      limits: { seconds: 0.05 },
    });
    expect(result).toMatchObject({ stopped: "time", steps: 0 });
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it("returns at the deadline even when the model ignores the abort signal", async () => {
    const deaf = new MockLanguageModelV4({
      modelId: "claude-haiku-5-5",
      doGenerate: () => new Promise(() => {}),
    });
    const started = Date.now();
    const result = await runAgent({
      ...base,
      model: deaf,
      limits: { seconds: 0.05 },
    });
    expect(result).toMatchObject({ stopped: "time", steps: 0 });
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it("cuts off a slow tool at the deadline, keeping what came before", async () => {
    let calls = 0;
    const slowThenStuck = tool({
      name: "lookup",
      access: "public",
      description: "Looks up a word, slowly the second time.",
      input: z.object({ word: z.string() }),
      run: async () =>
        ++calls === 1
          ? "found it"
          : new Promise<string>((resolve) =>
              setTimeout(() => resolve("late"), 5_000),
            ),
    });
    const started = Date.now();
    const result = await runAgent({
      ...base,
      tools: [slowThenStuck],
      model: loopingModel("claude-haiku-5-5"),
      limits: { seconds: 0.2 },
    });
    expect(result).toMatchObject({ stopped: "time", steps: 2 });
    expect(result.calls.map((c) => c.result)).toEqual(["found it"]);
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});
