import { generateText, simulateReadableStream, streamText } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { chatModel, toChatTools } from "@/lib/chat";
import { tool } from "@/lib/tool";

// The provider's models by id, read by the mocked createAnthropic.
const models = vi.hoisted(() => ({}) as Record<string, unknown>);

vi.mock("@ai-sdk/anthropic", () => ({
  createAnthropic: () => (id: string) => models[id],
}));

const MAIN = "claude-sonnet-5-5";
const SMALL = "claude-haiku-5-5";

const usage = {
  inputTokens: {
    total: 5,
    noCache: 5,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};
const finish = { unified: "stop" as const, raw: undefined };

/** The spies behind each model, kept so a test can read their calls. */
const spies: Record<
  string,
  { generate: ReturnType<typeof vi.fn>; stream: ReturnType<typeof vi.fn> }
> = {};

/**
 * A model with the given id that answers "ok" to generate and to stream, or,
 * when down, throws before any output.
 */
function model(id: string, { down = false } = {}): MockLanguageModelV4 {
  const generate = vi.fn(async () => {
    if (down) throw new Error("main down");
    return {
      content: [{ type: "text" as const, text: "ok" }],
      finishReason: finish,
      usage,
      warnings: [],
    };
  });
  const stream = vi.fn(async () => {
    if (down) throw new Error("main down");
    return {
      stream: simulateReadableStream({
        chunks: [
          { type: "text-start" as const, id: "t1" },
          { type: "text-delta" as const, id: "t1", delta: "ok" },
          { type: "text-end" as const, id: "t1" },
          { type: "finish" as const, finishReason: finish, usage },
        ],
      }),
    };
  });
  spies[id] = { generate, stream };
  return new MockLanguageModelV4({
    modelId: id,
    doGenerate: generate,
    doStream: stream,
  });
}

beforeEach(() => {
  for (const key of Object.keys(models)) delete models[key];
  for (const key of Object.keys(spies)) delete spies[key];
  models[MAIN] = model(MAIN);
  models[SMALL] = model(SMALL);
});

describe("chatModel fallback", () => {
  it("answers with the small model when the main doGenerate throws", async () => {
    models[MAIN] = model(MAIN, { down: true });

    const result = await generateText({ model: chatModel(MAIN), prompt: "hi" });

    expect(result.text).toBe("ok");
    expect(spies[SMALL].generate.mock.calls).toHaveLength(1);
  });

  it("streams from the small model when the main doStream throws before it returns", async () => {
    models[MAIN] = model(MAIN, { down: true });

    const result = streamText({ model: chatModel(MAIN), prompt: "hi" });

    expect(await result.text).toBe("ok");
    expect(spies[SMALL].stream.mock.calls).toHaveLength(1);
  });

  it.each([["small"], [SMALL]])(
    "has no fallback for %s: a rejecting call rejects once, with its own error",
    async (id) => {
      models[SMALL] = model(SMALL, { down: true });

      await expect(
        generateText({ model: chatModel(id), prompt: "hi" }),
      ).rejects.toThrow("main down");
      expect(spies[SMALL].generate.mock.calls).toHaveLength(1);
    },
  );

  it("never calls the small model when the main call succeeds", async () => {
    const result = await generateText({ model: chatModel(MAIN), prompt: "hi" });

    expect(result.text).toBe("ok");
    expect(spies[SMALL].generate.mock.calls).toEqual([]);
  });
});

describe("chatModel", () => {
  it("uses the provider's default model, or the id it is given", () => {
    const fallback = chatModel("");
    const chosen = chatModel("claude-sonnet-5-5");

    expect(typeof fallback === "object" && fallback.modelId).toBe(
      "claude-haiku-5-5",
    );
    expect(typeof chosen === "object" && chosen.modelId).toBe(
      "claude-sonnet-5-5",
    );
  });
});

describe("toChatTools", () => {
  it("keeps each tool's description, schema and run", async () => {
    const echo = tool({
      name: "echo",
      description: "Repeats the text.",
      input: z.object({ text: z.string() }),
      run: ({ text }) => text,
    });

    const tools = toChatTools([echo]);

    expect(Object.keys(tools)).toEqual(["echo"]);
    expect(tools.echo.description).toBe("Repeats the text.");
    expect(tools.echo.inputSchema).toBe(echo.input);
    const output = await tools.echo.execute?.(
      { text: "hi" },
      { toolCallId: "1", messages: [], context: {} },
    );
    expect(output).toBe("hi");
  });
});
