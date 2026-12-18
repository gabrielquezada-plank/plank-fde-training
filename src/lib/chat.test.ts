import { APICallError, type LanguageModelV4 } from "@ai-sdk/provider";
import { generateText, simulateReadableStream, streamText } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { chatModel, forgetChatModels, toChatTools } from "@/lib/chat";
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

/** A retryable API error, as the provider throws on an outage (503). */
function outage(): APICallError {
  return new APICallError({
    message: "main down",
    url: "https://api.anthropic.com/v1/messages",
    requestBodyValues: {},
    statusCode: 503,
    isRetryable: true,
  });
}

/** A non-retryable API error, as the provider throws on a bad request (400). */
function badRequest(): APICallError {
  return new APICallError({
    message: "bad request",
    url: "https://api.anthropic.com/v1/messages",
    requestBodyValues: {},
    statusCode: 400,
    isRetryable: false,
  });
}

/**
 * A model with the given id that answers "ok" to generate and to stream, or,
 * when given an error, throws it before any output.
 */
function model(
  id: string,
  { fail }: { fail?: () => Error } = {},
): MockLanguageModelV4 {
  const generate = vi.fn(async () => {
    if (fail) throw fail();
    return {
      content: [{ type: "text" as const, text: "ok" }],
      finishReason: finish,
      usage,
      warnings: [],
    };
  });
  const stream = vi.fn(async () => {
    if (fail) throw fail();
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
  forgetChatModels();
  for (const key of Object.keys(models)) delete models[key];
  for (const key of Object.keys(spies)) delete spies[key];
  models[MAIN] = model(MAIN);
  models[SMALL] = model(SMALL);
});

describe("chatModel fallback", () => {
  it("answers with the small model when the main doGenerate throws", async () => {
    models[MAIN] = model(MAIN, { fail: outage });

    const result = await generateText({ model: chatModel(MAIN), prompt: "hi" });

    expect(result.text).toBe("ok");
    expect(spies[MAIN].generate.mock.calls).toHaveLength(1);
    expect(spies[SMALL].generate.mock.calls).toHaveLength(1);
  });

  it("streams from the small model when the main doStream throws before it returns", async () => {
    models[MAIN] = model(MAIN, { fail: outage });

    const result = streamText({ model: chatModel(MAIN), prompt: "hi" });

    expect(await result.text).toBe("ok");
    expect(spies[MAIN].stream.mock.calls).toHaveLength(1);
    expect(spies[SMALL].stream.mock.calls).toHaveLength(1);
  });

  it("does not fall back on a non-retryable error such as a bad request", async () => {
    models[MAIN] = model(MAIN, { fail: badRequest });

    await expect(
      generateText({ model: chatModel(MAIN), prompt: "hi" }),
    ).rejects.toThrow("bad request");
    expect(spies[MAIN].generate.mock.calls).toHaveLength(1);
    expect(spies[SMALL].generate.mock.calls).toEqual([]);
  });

  it("does not fall back once the caller has aborted", async () => {
    models[MAIN] = model(MAIN, { fail: outage });
    const controller = new AbortController();
    controller.abort();
    const main = chatModel(MAIN) as LanguageModelV4;

    await expect(
      main.doGenerate({
        prompt: [],
        abortSignal: controller.signal,
      } as Parameters<LanguageModelV4["doGenerate"]>[0]),
    ).rejects.toThrow("main down");
    expect(spies[MAIN].generate.mock.calls).toHaveLength(1);
    expect(spies[SMALL].generate.mock.calls).toEqual([]);
  });

  it("skips a main model that just failed, for a while", async () => {
    models[MAIN] = model(MAIN, { fail: outage });
    const chat = chatModel(MAIN);

    await generateText({ model: chat, prompt: "hi" });
    const result = await generateText({ model: chat, prompt: "again" });

    expect(result.text).toBe("ok");
    expect(spies[MAIN].generate.mock.calls).toHaveLength(1);
    expect(spies[SMALL].generate.mock.calls).toHaveLength(2);
  });

  it.each([["small"], [SMALL]])(
    "has no fallback for %s: a rejecting call rejects once, with its own error",
    async (id) => {
      models[SMALL] = model(SMALL, { fail: outage });

      // maxRetries: 0 so the SDK's own retries don't count as extra calls.
      await expect(
        generateText({ model: chatModel(id), prompt: "hi", maxRetries: 0 }),
      ).rejects.toThrow("main down");
      expect(spies[SMALL].generate.mock.calls).toHaveLength(1);
    },
  );

  it("never calls the small model when the main call succeeds", async () => {
    const result = await generateText({ model: chatModel(MAIN), prompt: "hi" });

    expect(result.text).toBe("ok");
    expect(spies[MAIN].generate.mock.calls).toHaveLength(1);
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
