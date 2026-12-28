import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { MAX_ROUNDS, anthropic } from "@/lib/providers";
import { tool } from "@/lib/tool";
import { calculator, type ToolCall } from "@/lib/tools";

/** A recorded reply: text and tool_use blocks, how it stopped, and its usage. */
type Reply = {
  blocks: ({ text: string } | { id: string; name: string; json: string })[];
  stop: "end_turn" | "tool_use" | "max_tokens";
};

/** The server-sent events the Messages API streams for one reply. */
function sse(reply: Reply) {
  const events: object[] = [
    {
      type: "message_start",
      message: {
        id: "msg",
        type: "message",
        role: "assistant",
        model: "test-model",
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 1 },
      },
    },
  ];
  reply.blocks.forEach((block, index) => {
    if ("text" in block) {
      events.push(
        {
          type: "content_block_start",
          index,
          content_block: { type: "text", text: "" },
        },
        {
          type: "content_block_delta",
          index,
          delta: { type: "text_delta", text: block.text },
        },
      );
    } else {
      events.push(
        {
          type: "content_block_start",
          index,
          content_block: {
            type: "tool_use",
            id: block.id,
            name: block.name,
            input: {},
          },
        },
        {
          type: "content_block_delta",
          index,
          delta: { type: "input_json_delta", partial_json: block.json },
        },
      );
    }
    // A reply cut off by max_tokens never closes its last block.
    if (reply.stop !== "max_tokens" || index < reply.blocks.length - 1) {
      events.push({ type: "content_block_stop", index });
    }
  });
  events.push(
    {
      type: "message_delta",
      delta: { stop_reason: reply.stop, stop_sequence: null },
      usage: { input_tokens: 10, output_tokens: 5 },
    },
    { type: "message_stop" },
  );
  return events
    .map(
      (e) =>
        `event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`,
    )
    .join("");
}

/** Answers each request with the next recorded reply and records the bodies. */
function recorded(replies: Reply[]) {
  const bodies: { messages: unknown[]; tools?: unknown[] }[] = [];
  const fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    const reply = replies[bodies.length - 1];
    if (!reply) throw new Error("No more recorded replies.");
    return new Response(sse(reply), {
      headers: { "content-type": "text/event-stream" },
    });
  }) as typeof globalThis.fetch;
  return { provider: anthropic({ apiKey: "test", fetch }), bodies };
}

async function turn(
  provider: ReturnType<typeof anthropic>,
  tools = [calculator],
) {
  let text = "";
  const calls: ToolCall[] = [];
  const usage = await provider.stream(
    {
      model: "test-model",
      messages: [{ role: "user", content: "What is 1234 * 5678?" }],
      tools,
    },
    { text: (d) => (text += d), tool: (c) => calls.push(c) },
  );
  return { text, calls, usage };
}

describe("the tool loop", () => {
  it("runs a tool call and sends the exact tool_result back", async () => {
    const { provider, bodies } = recorded([
      {
        blocks: [
          { text: "Let me calculate. " },
          {
            id: "toolu_1",
            name: "calculator",
            json: '{"expression":"1234 * 5678"}',
          },
        ],
        stop: "tool_use",
      },
      { blocks: [{ text: "It is 7,006,652." }], stop: "end_turn" },
    ]);

    const { text, calls, usage } = await turn(provider);

    expect(calls).toEqual([
      {
        name: "calculator",
        input: { expression: "1234 * 5678" },
        result: "7006652",
        isError: false,
      },
    ]);
    expect(text).toBe("Let me calculate. It is 7,006,652.");
    expect(usage).toEqual({ inputTokens: 20, outputTokens: 10 });

    // The tools go out in the API's format, with eager input streaming.
    expect(bodies[0].tools).toEqual([
      expect.objectContaining({
        name: "calculator",
        eager_input_streaming: true,
        input_schema: expect.objectContaining({ type: "object" }),
      }),
    ]);
    // The second request carries the assistant's tool_use and the result.
    expect(bodies[1].messages.slice(1)).toEqual([
      {
        role: "assistant",
        content: [
          { type: "text", text: "Let me calculate. " },
          {
            type: "tool_use",
            id: "toolu_1",
            name: "calculator",
            input: { expression: "1234 * 5678" },
          },
        ],
      },
      {
        role: "user",
        content: [
          { type: "tool_result", tool_use_id: "toolu_1", content: "7006652" },
        ],
      },
    ]);
  });

  it("sends several results back together, in order, in one message", async () => {
    const { provider, bodies } = recorded([
      {
        blocks: [
          { id: "a", name: "calculator", json: '{"expression":"1 + 1"}' },
          { id: "b", name: "calculator", json: '{"expression":"2 * 3"}' },
        ],
        stop: "tool_use",
      },
      { blocks: [{ text: "2 and 6." }], stop: "end_turn" },
    ]);
    await turn(provider);
    expect(bodies[1].messages.at(-1)).toEqual({
      role: "user",
      content: [
        { type: "tool_result", tool_use_id: "a", content: "2" },
        { type: "tool_result", tool_use_id: "b", content: "6" },
      ],
    });
  });

  it("runs nothing when max_tokens cuts a reply inside a tool call", async () => {
    const run = vi.fn(async () => "ran");
    const spy = tool({
      name: "calculator",
      access: "public",
      description: "Spy.",
      input: z.object({ expression: z.string() }),
      run,
    });
    const { provider, bodies } = recorded([
      {
        blocks: [
          { id: "cut", name: "calculator", json: '{"expression":"1234 *' },
        ],
        stop: "max_tokens",
      },
    ]);
    const { calls } = await turn(provider, [spy]);
    expect(run).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
    expect(bodies).toHaveLength(1);
  });

  it("returns unknown tools, invalid input and failures as error results", async () => {
    const failing = tool({
      name: "explode",
      access: "public",
      description: "Fails.",
      input: z.object({}),
      run: () => {
        throw new Error("boom");
      },
    });
    const { provider, bodies } = recorded([
      {
        blocks: [
          { id: "u", name: "nowhere", json: "{}" },
          { id: "i", name: "calculator", json: '{"expression":4}' },
          { id: "f", name: "explode", json: "{}" },
          { id: "c", name: "calculator", json: '{"expression":"1 / 0"}' },
        ],
        stop: "tool_use",
      },
      { blocks: [{ text: "Sorry." }], stop: "end_turn" },
    ]);
    const { calls } = await turn(provider, [calculator, failing]);

    expect(calls.map((c) => [c.name, c.isError])).toEqual([
      ["nowhere", true],
      ["calculator", true],
      ["explode", true],
      ["calculator", true],
    ]);
    expect(calls[0].result).toBe("Unknown tool: nowhere.");
    expect(calls[1].result).toMatch(/^Invalid input/);
    expect(calls[2].result).toBe("boom");
    expect(calls[3].result).toMatch(/not a finite number/);
    expect(bodies[1].messages.at(-1)).toMatchObject({
      content: [
        { tool_use_id: "u", is_error: true },
        { tool_use_id: "i", is_error: true },
        { tool_use_id: "f", is_error: true },
        { tool_use_id: "c", is_error: true },
      ],
    });
  });

  it("ends the turn when a tool_use stop holds no tool call", async () => {
    const { provider, bodies } = recorded([
      { blocks: [{ text: "Hmm." }], stop: "tool_use" },
    ]);
    const { text, calls } = await turn(provider);
    expect(text).toBe("Hmm.");
    expect(calls).toEqual([]);
    expect(bodies).toHaveLength(1);
  });

  it(`stops after ${MAX_ROUNDS} rounds`, async () => {
    const asks: Reply = {
      blocks: [{ id: "x", name: "calculator", json: '{"expression":"1"}' }],
      stop: "tool_use",
    };
    const { provider, bodies } = recorded(Array(MAX_ROUNDS + 2).fill(asks));
    const { calls } = await turn(provider);
    expect(bodies).toHaveLength(MAX_ROUNDS);
    expect(calls).toHaveLength(MAX_ROUNDS);
  });
});
