import { createAnthropic } from "@ai-sdk/anthropic";
import { simulateReadableStream, streamText } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it, vi } from "vitest";

import { chain } from "@/lib/routing";

/** The real Anthropic adapter, answering from a server-sent event stream. */
function anthropicStreaming(events: object[]) {
  const body = events
    .map(
      (event) =>
        `event: ${(event as { type: string }).type}\ndata: ${JSON.stringify(event)}\n\n`,
    )
    .join("");
  return createAnthropic({
    apiKey: "test",
    fetch: async () =>
      new Response(body, { headers: { "content-type": "text/event-stream" } }),
  })("claude-sonnet-5-5");
}

const usage = {
  inputTokens: {
    total: 5,
    noCache: 5,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

/** A model that streams "ok", with a spy on its calls. */
function healthy() {
  const doStream = vi.fn(async () => ({
    stream: simulateReadableStream({
      chunks: [
        { type: "text-start" as const, id: "t1" },
        { type: "text-delta" as const, id: "t1", delta: "ok" },
        { type: "text-end" as const, id: "t1" },
        {
          type: "finish" as const,
          finishReason: { unified: "stop" as const, raw: undefined },
          usage,
        },
      ],
    }),
  }));
  return {
    model: new MockLanguageModelV4({ modelId: "claude-haiku-5-5", doStream }),
    doStream,
  };
}

const overloaded = {
  type: "error",
  error: { type: "overloaded_error", message: "Overloaded" },
};
const messageStart = {
  type: "message_start",
  message: {
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: "claude-sonnet-5-5",
    content: [],
    stop_reason: null,
    usage: { input_tokens: 5, output_tokens: 0 },
  },
};

describe("chain with an overload inside the stream", () => {
  it("falls back when the overload arrives after the 200, before any text", async () => {
    const next = healthy();

    const result = streamText({
      model: chain([anthropicStreaming([overloaded]), next.model]),
      prompt: "hi",
      maxRetries: 0,
    });

    expect(await result.text).toBe("ok");
    expect(next.doStream).toHaveBeenCalledTimes(1);
  });

  it("passes an overload after text on as it is, with no fallback", async () => {
    const next = healthy();
    const errors: unknown[] = [];

    const result = streamText({
      model: chain([
        anthropicStreaming([
          messageStart,
          {
            type: "content_block_start",
            index: 0,
            content_block: { type: "text", text: "" },
          },
          {
            type: "content_block_delta",
            index: 0,
            delta: { type: "text_delta", text: "Partial" },
          },
          overloaded,
        ]),
        next.model,
      ]),
      prompt: "hi",
      maxRetries: 0,
      onError: ({ error }) => {
        errors.push(error);
      },
    });

    expect(await result.text).toBe("Partial");
    expect(errors).toHaveLength(1);
    expect(next.doStream).not.toHaveBeenCalled();
  });
});
