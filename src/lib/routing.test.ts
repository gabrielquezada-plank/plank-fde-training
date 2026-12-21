import { APICallError, type LanguageModelV4 } from "@ai-sdk/provider";
import { generateText, simulateReadableStream, streamText } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  aiModel,
  allRoutes,
  chain,
  forgetModels,
  modelFor,
  modelIdOf,
  routes,
  TASKS,
  withOverrides,
} from "@/lib/routing";
import { anthropic } from "@/lib/providers";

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

/** A retryable API error, as the provider throws on a rate limit (429). */
function rateLimited(): APICallError {
  return new APICallError({
    message: "slow down",
    url: "https://api.anthropic.com/v1/messages",
    requestBodyValues: {},
    statusCode: 429,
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
  forgetModels();
  for (const key of Object.keys(models)) delete models[key];
  for (const key of Object.keys(spies)) delete spies[key];
  models[MAIN] = model(MAIN);
  models[SMALL] = model(SMALL);
});

/** The chain the old chat model had: the main model, then the small one. */
function mainThenSmall() {
  return chain([aiModel("anthropic", MAIN), aiModel("anthropic", SMALL)]);
}

describe("chain", () => {
  it("answers with the small model when the main doGenerate throws", async () => {
    models[MAIN] = model(MAIN, { fail: outage });

    const result = await generateText({ model: mainThenSmall(), prompt: "hi" });

    expect(result.text).toBe("ok");
    expect(spies[MAIN].generate.mock.calls).toHaveLength(1);
    expect(spies[SMALL].generate.mock.calls).toHaveLength(1);
  });

  it("streams from the small model when the main doStream throws before it returns", async () => {
    models[MAIN] = model(MAIN, { fail: outage });

    const result = streamText({ model: mainThenSmall(), prompt: "hi" });

    expect(await result.text).toBe("ok");
    expect(spies[MAIN].stream.mock.calls).toHaveLength(1);
    expect(spies[SMALL].stream.mock.calls).toHaveLength(1);
  });

  it("does not fall back on a non-retryable error such as a bad request", async () => {
    models[MAIN] = model(MAIN, { fail: badRequest });

    await expect(
      generateText({ model: mainThenSmall(), prompt: "hi" }),
    ).rejects.toThrow("bad request");
    expect(spies[MAIN].generate.mock.calls).toHaveLength(1);
    expect(spies[SMALL].generate.mock.calls).toEqual([]);
  });

  it("does not fall back once the caller has aborted", async () => {
    models[MAIN] = model(MAIN, { fail: outage });
    const controller = new AbortController();
    controller.abort();
    const main = mainThenSmall() as LanguageModelV4;

    await expect(
      main.doGenerate({
        prompt: [],
        abortSignal: controller.signal,
      } as Parameters<LanguageModelV4["doGenerate"]>[0]),
    ).rejects.toThrow("main down");
    expect(spies[MAIN].generate.mock.calls).toHaveLength(1);
    expect(spies[SMALL].generate.mock.calls).toEqual([]);
  });

  it("falls back on a rate limit (429) too", async () => {
    models[MAIN] = model(MAIN, { fail: rateLimited });

    const result = await generateText({ model: mainThenSmall(), prompt: "hi" });

    expect(result.text).toBe("ok");
    expect(spies[SMALL].generate.mock.calls).toHaveLength(1);
  });

  it("hands the next model the same params", async () => {
    models[MAIN] = model(MAIN, { fail: outage });

    await generateText({ model: mainThenSmall(), prompt: "hi" });

    expect(spies[SMALL].generate.mock.calls[0][0]).toEqual(
      spies[MAIN].generate.mock.calls[0][0],
    );
  });

  it("remembers no failure: the next call tries the first model again", async () => {
    models[MAIN] = model(MAIN, { fail: outage });
    const chat = mainThenSmall();

    await generateText({ model: chat, prompt: "hi" });
    await generateText({ model: chat, prompt: "again" });

    expect(spies[MAIN].generate.mock.calls).toHaveLength(2);
    expect(spies[SMALL].generate.mock.calls).toHaveLength(2);
  });

  it("is the model itself when it has one: a rejecting call rejects once, with its own error", async () => {
    models[SMALL] = model(SMALL, { fail: outage });
    const only = aiModel("anthropic", SMALL);

    expect(chain([only])).toBe(only);
    // maxRetries: 0 so the SDK's own retries don't count as extra calls.
    await expect(
      generateText({ model: chain([only]), prompt: "hi", maxRetries: 0 }),
    ).rejects.toThrow("main down");
    expect(spies[SMALL].generate.mock.calls).toHaveLength(1);
  });

  it("never calls the small model when the main call succeeds", async () => {
    const result = await generateText({ model: mainThenSmall(), prompt: "hi" });

    expect(result.text).toBe("ok");
    expect(spies[MAIN].generate.mock.calls).toHaveLength(1);
    expect(spies[SMALL].generate.mock.calls).toEqual([]);
  });
});

describe("routes", () => {
  it("gives every task a route, each resolving to a provider's model", () => {
    const ids = anthropic().models.map((m) => m.id);

    expect(Object.keys(routes).sort()).toEqual([...TASKS].sort());
    for (const route of allRoutes) expect(ids).toContain(modelIdOf(route));
    for (const task of TASKS) {
      expect(routes[task].length).toBeGreaterThan(0);
      expect(modelFor(task).modelId).toBe(modelIdOf(routes[task][0]));
    }
  });

  it("names the small and large models of each provider", () => {
    expect(allRoutes).toEqual(["anthropic/small", "anthropic/large"]);
    expect(modelIdOf("anthropic/small")).toBe("claude-haiku-5-5");
    expect(modelIdOf("anthropic/large")).toBe("claude-sonnet-5-5");
  });
});

describe("withOverrides", () => {
  const table = {
    ...routes,
    chat: ["anthropic/small", "anthropic/large"],
  } satisfies typeof routes;

  it("replaces a task's first route and keeps the rest behind it", () => {
    const result = withOverrides(
      table,
      "chat=anthropic/large, judge=anthropic/large",
    );

    expect(result.chat).toEqual(["anthropic/large", "anthropic/large"]);
    expect(result.judge).toEqual(["anthropic/large"]);
    expect(result.extract).toEqual(table.extract);
  });

  it.each([[undefined], [""], [" , "]])("treats %j as no override", (raw) => {
    expect(withOverrides(table, raw)).toEqual(table);
  });

  it.each([
    ["chat=anthropic/medium"],
    ["titles=anthropic/small"],
    ["chat"],
    ["chat=anthropic/small=x"],
    ["chat=anthropic/small,chat=anthropic/large"],
  ])("throws on %s, listing the tasks and routes", (raw) => {
    expect(() => withOverrides(table, raw)).toThrow(
      /Tasks: chat, generate, research, summarize, extract, triage, read, judge\. Routes: anthropic\/small, anthropic\/large\./,
    );
  });
});
