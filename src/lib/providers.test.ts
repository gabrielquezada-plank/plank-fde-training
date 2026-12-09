import type Anthropic from "@anthropic-ai/sdk";
import type OpenAI from "openai";
import { describe, expect, it } from "vitest";

import { anthropic, openai, type Completion } from "@/lib/providers";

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
  stream: (onText: (delta: string) => void) => Promise<unknown>,
) {
  const deltas: string[] = [];
  const usage = await stream((delta) => deltas.push(delta));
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
    const { deltas, usage } = await collect((onText) =>
      provider.stream(completion, onText),
    );
    expect(deltas).toEqual(["Bl", "ue"]);
    expect(usage).toEqual({ inputTokens: 15, outputTokens: 4 });
  });

  it("sends the model, system prompt, messages and settings", async () => {
    const { fetch, requests } = fakeFetch(events);
    await anthropic({ apiKey: "test", fetch }).stream(
      { ...completion, effort: "low", temperature: 0.5 },
      () => {},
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

  it("lists priced models, with the default first", () => {
    const { models } = anthropic();
    expect(models[0].id).toBe("claude-opus-5-5");
    expect(models.map((m) => m.id)).toContain("claude-haiku-5-5");
    expect(models.every((m) => m.price)).toBe(true);
  });

  it("creates no SDK object until the first request", () => {
    // No key and no fetch: choosing the provider must not throw.
    expect(() => anthropic({ apiKey: undefined })).not.toThrow();
  });
});

describe("openai()", () => {
  const response = (status: string, extra: object = {}) =>
    ({
      id: "resp_1",
      object: "response",
      status,
      usage: {
        input_tokens: 20,
        output_tokens: 6,
        total_tokens: 26,
        input_tokens_details: { cached_tokens: 0 },
        output_tokens_details: { reasoning_tokens: 0 },
      },
      ...extra,
    }) as unknown as OpenAI.Responses.Response;

  const delta = (text: string, n: number) =>
    ({
      type: "response.output_text.delta",
      delta: text,
      item_id: "msg_1",
      output_index: 0,
      content_index: 0,
      logprobs: [],
      sequence_number: n,
    }) satisfies OpenAI.Responses.ResponseTextDeltaEvent;

  it("streams text deltas in order and takes usage from response.completed", async () => {
    const events: OpenAI.Responses.ResponseStreamEvent[] = [
      delta("Bl", 1),
      delta("ue", 2),
      {
        type: "response.completed",
        response: response("completed"),
        sequence_number: 3,
      },
    ];
    const { fetch, requests } = fakeFetch(events);
    const { deltas, usage } = await collect((onText) =>
      openai({ apiKey: "test", fetch }).stream(
        { ...completion, effort: "high" },
        onText,
      ),
    );
    expect(deltas).toEqual(["Bl", "ue"]);
    expect(usage).toEqual({ inputTokens: 20, outputTokens: 6 });
    expect(requests[0].url).toMatch(/\/responses$/);
    expect(requests[0].body).toEqual({
      model: "test-model",
      instructions: "Answer in one word.",
      input: completion.messages,
      max_output_tokens: 100,
      reasoning: { effort: "high" },
      stream: true,
    });
  });

  it("still reports usage when the reply is cut off", async () => {
    const { fetch } = fakeFetch([
      delta("Bl", 1),
      {
        type: "response.incomplete",
        response: response("incomplete"),
        sequence_number: 2,
      },
    ]);
    const usage = await openai({ apiKey: "test", fetch }).stream(
      completion,
      () => {},
    );
    expect(usage).toEqual({ inputTokens: 20, outputTokens: 6 });
  });

  it("throws the API's message when the response failed", async () => {
    const { fetch } = fakeFetch([
      {
        type: "response.failed",
        response: response("failed", {
          error: { code: "server_error", message: "The model is overloaded." },
        }),
        sequence_number: 1,
      },
    ]);
    await expect(
      openai({ apiKey: "test", fetch }).stream(completion, () => {}),
    ).rejects.toThrow("The model is overloaded.");
  });

  it("names its models without a price", () => {
    const { models } = openai();
    expect(models.map((m) => m.id)).toContain("gpt-5.4-mini");
    expect(models.some((m) => m.price)).toBe(false);
  });
});
