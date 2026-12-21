import { generateText, simulateReadableStream, streamText } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { query } from "@/lib/db";

// Haiku is down on purpose; the provider's models answer "ok".
vi.mock("@/lib/env", async (original) => ({
  ...(await original<typeof import("@/lib/env")>()),
  OUTAGE: "claude-haiku-5-5",
}));

const calls = vi.hoisted(() => [] as string[]);

vi.mock("@ai-sdk/anthropic", () => ({
  createAnthropic: () => (id: string) =>
    new MockLanguageModelV4({
      modelId: id,
      doGenerate: async () => {
        calls.push(id);
        return {
          content: [{ type: "text", text: "ok" }],
          finishReason: { unified: "stop", raw: undefined },
          usage,
          warnings: [],
          // As the API's response says which model answered.
          response: { modelId: id },
        };
      },
      doStream: async () => {
        calls.push(id);
        return {
          stream: simulateReadableStream({
            chunks: [
              { type: "text-start", id: "t1" },
              { type: "text-delta", id: "t1", delta: "ok" },
              { type: "text-end", id: "t1" },
              {
                type: "finish",
                finishReason: { unified: "stop", raw: undefined },
                usage,
              },
            ],
          }),
        };
      },
    }),
}));

const usage = {
  inputTokens: {
    total: 5,
    noCache: 5,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

const { aiModel, chain, checkOutage, forgetModels } =
  await import("@/lib/routing");
const { withTrace } = await import("@/lib/tracing");

const HAIKU = "claude-haiku-5-5";
const SONNET = "claude-sonnet-5-5";

const rows = () =>
  query<{ model: string; ok: boolean; error: string | null }>(
    "select model, ok, error from traces order by created_at, seq",
  );

beforeEach(async () => {
  forgetModels();
  calls.length = 0;
  await query("delete from traces");
});

describe("OUTAGE", () => {
  it("fails the named model before the network, traced with its reason, and the chain recovers", async () => {
    const result = await withTrace({ tenant: "t", name: "chat" }, () =>
      generateText({
        model: chain([
          aiModel("anthropic", HAIKU),
          aiModel("anthropic", SONNET),
        ]),
        prompt: "hi",
      }),
    );

    expect(result.text).toBe("ok");
    expect(result.response.modelId).toBe(SONNET);
    // Haiku's adapter was never called: the failure came before it.
    expect(calls).toEqual([SONNET]);
    expect(await rows()).toEqual([
      { model: HAIKU, ok: false, error: `Simulated outage of ${HAIKU}` },
      { model: SONNET, ok: true, error: null },
    ]);
  });

  it("falls back before a stream starts", async () => {
    const result = streamText({
      model: chain([aiModel("anthropic", HAIKU), aiModel("anthropic", SONNET)]),
      prompt: "hi",
    });

    expect(await result.text).toBe("ok");
    expect(calls).toEqual([SONNET]);
  });

  it("fails a chain with no healthy model, once per attempt", async () => {
    await expect(
      generateText({
        model: chain([aiModel("anthropic", HAIKU)]),
        prompt: "hi",
        maxRetries: 0,
      }),
    ).rejects.toThrow(`Simulated outage of ${HAIKU}`);
    expect(calls).toEqual([]);
  });
});

describe("checkOutage", () => {
  it.each([[undefined], [""], ["  "]])("treats %j as no outage", (raw) => {
    expect(checkOutage(raw)).toBeUndefined();
  });

  it.each([["anthropic"], [HAIKU], [SONNET]])("accepts %s", (raw) => {
    expect(checkOutage(raw)).toBe(raw);
  });

  it("throws on anything else, listing what it accepts", () => {
    expect(() => checkOutage("openai")).toThrow(
      /OUTAGE has "openai"\. It names a provider or a model: anthropic, claude-haiku-5-5/,
    );
  });
});
