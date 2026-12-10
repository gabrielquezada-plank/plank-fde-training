import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";

import { anthropic, type Completion } from "@/lib/providers";

/**
 * A fake fetch that answers every request with the given events as a
 * server-sent event stream, and records each request it receives.
 */
function fakeFetch(events: object[]) {
  const requests: { url: string; body: Record<string, unknown> }[] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    requests.push({
      url: String(input),
      body: JSON.parse(String(init?.body)),
    });
    const sse = events
      .map(
        (e) =>
          `event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`,
      )
      .join("");
    return new Response(sse, {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    });
  };
  return { fetch: fetch as typeof globalThis.fetch, requests };
}

const completion: Completion = {
  model: "test-model",
  system: "Answer in one word.",
  messages: [
    { role: "user", content: "Hi" },
    { role: "assistant", content: "Hello" },
    { role: "user", content: "Sky colour?" },
  ],
  maxTokens: 100,
};

async function collect(
  stream: (events: { text: (delta: string) => void }) => Promise<unknown>,
) {
  const deltas: string[] = [];
  const usage = await stream({ text: (delta) => deltas.push(delta) });
  return { deltas, usage };
}

describe("anthropic()", () => {
  const events: Anthropic.RawMessageStreamEvent[] = [
    {
      type: "message_start",
      message: {
        id: "msg_1",
        type: "message",
        role: "assistant",
        model: "test-model",
        content: [],
        stop_reason: null,
        stop_sequence: null,
        stop_details: null,
        container: null,
        usage: {
          input_tokens: 12,
          output_tokens: 1,
          cache_creation_input_tokens: null,
          cache_read_input_tokens: null,
          server_tool_use: null,
          service_tier: null,
        },
      } as unknown as Anthropic.Message,
    },
    {
      type: "content_block_start",
      index: 0,
      content_block: { type: "text", text: "", citations: null },
    },
    {
      type: "content_block_delta",
      index: 0,
      delta: { type: "text_delta", text: "Bl" },
    },
    {
      type: "content_block_delta",
      index: 0,
      delta: { type: "text_delta", text: "ue" },
    },
    { type: "content_block_stop", index: 0 },
    {
      type: "message_delta",
      delta: { stop_reason: "end_turn", stop_sequence: null },
      usage: { input_tokens: 15, output_tokens: 4 },
    } as unknown as Anthropic.RawMessageDeltaEvent,
    { type: "message_stop" },
  ];

  it("streams text deltas in order and takes usage from the final event", async () => {
    const { fetch } = fakeFetch(events);
    const provider = anthropic({ apiKey: "test", fetch });
    const { deltas, usage } = await collect((events) =>
      provider.stream(completion, events),
    );
    expect(deltas).toEqual(["Bl", "ue"]);
    expect(usage).toEqual({ inputTokens: 15, outputTokens: 4 });
  });

  it("sends the model, system prompt, messages and settings", async () => {
    const { fetch, requests } = fakeFetch(events);
    await anthropic({ apiKey: "test", fetch }).stream(
      { ...completion, effort: "low", temperature: 0.5 },
      { text: () => {} },
    );
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toMatch(/\/v1\/messages$/);
    expect(requests[0].body).toEqual({
      model: "test-model",
      max_tokens: 100,
      system: "Answer in one word.",
      messages: completion.messages,
      output_config: { effort: "low" },
      temperature: 0.5,
      stream: true,
    });
  });

  it("lists priced models, with the cheapest, Haiku, first as the default", () => {
    const { models } = anthropic();
    expect(models[0].id).toBe("claude-haiku-5-5");
    expect(models.map((m) => m.id)).toContain("claude-opus-5-5");
    const prices = models.map((m) => m.price!.input);
    expect(prices[0]).toBe(Math.min(...prices));
    expect(models.every((m) => m.price)).toBe(true);
  });

  it("creates no SDK object until the first request", () => {
    // No key and no fetch: choosing the provider must not throw.
    expect(() => anthropic({ apiKey: undefined })).not.toThrow();
  });
});
