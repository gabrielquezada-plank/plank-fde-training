import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { BadRequest, MAX_MESSAGE_LENGTH } from "@/app/api/chat/types";
import { query } from "@/lib/db";
import { RATE_LIMIT_PER_HOUR } from "@/lib/env";
import { CHAT_BURST } from "@/lib/rate-limit";
import { addVersion, promptOf, setShares } from "@/lib/prompts";
import { PROMPT_NAME, SYSTEM_PROMPT } from "@/lib/system-prompt";
import { traced } from "@/lib/tracing";

const model = vi.hoisted(() => ({ current: undefined as unknown }));

vi.mock("@/lib/routing", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/routing")>();
  return { ...actual, modelFor: () => model.current };
});

// Outside a request there is no cookie jar: these tests run as a caller
// without a visitor id, which gets no memory.
vi.mock("@/lib/visitor", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/visitor")>()),
  visitorId: async () => undefined,
}));

const { POST, maxDuration } = await import("@/app/api/chat/route");

const usage = {
  inputTokens: {
    total: 5,
    noCache: 5,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};
const finish = (unified: "stop" | "tool-calls") => ({
  type: "finish" as const,
  finishReason: { unified, raw: undefined },
  usage,
});

type StreamPart =
  Awaited<
    ReturnType<MockLanguageModelV4["doStream"]>
  >["stream"] extends ReadableStream<infer Part>
    ? Part
    : never;

/** First step asks for the calculator; the second answers with text. */
function scriptedModel() {
  let step = 0;
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream<StreamPart>({
        chunks:
          step++ === 0
            ? [
                {
                  type: "tool-call" as const,
                  toolCallId: "call-1",
                  toolName: "calculator",
                  input: JSON.stringify({ expression: "1234 * 5678" }),
                },
                finish("tool-calls"),
              ]
            : [
                { type: "text-start" as const, id: "t1" },
                { type: "text-delta" as const, id: "t1", delta: "It is " },
                { type: "text-delta" as const, id: "t1", delta: "7006652." },
                { type: "text-end" as const, id: "t1" },
                finish("stop"),
              ],
      }),
    }),
  });
}

const post = (body: unknown) =>
  POST(
    new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

const question = {
  id: "m1",
  role: "user",
  parts: [{ type: "text", text: "What is 1234 * 5678?" }],
};

/** Reads an SSE body into its JSON chunks. */
async function chunks(response: Response) {
  const text = await response.text();
  return text
    .split("\n")
    .filter((line) => line.startsWith("data: ") && line !== "data: [DONE]")
    .map((line) => JSON.parse(line.slice("data: ".length)));
}

describe("POST /api/chat", () => {
  beforeEach(async () => {
    model.current = scriptedModel();
    // Each test starts with its caller under both limits.
    await query("delete from rate_limits");
  });

  it("streams a UI message stream with the tool call, its result and the text", async () => {
    const response = await post({ id: "chat-1", messages: [question] });

    expect(response.status).toBe(200);
    expect(response.headers.get("x-vercel-ai-ui-message-stream")).toBe("v1");
    const parts = await chunks(response);
    const types = parts.map((p) => p.type);
    expect(types[0]).toBe("start");
    expect(types.at(-1)).toBe("finish");
    expect(parts).toContainEqual(
      expect.objectContaining({
        type: "tool-input-available",
        toolName: "calculator",
        input: { expression: "1234 * 5678" },
      }),
    );
    expect(parts).toContainEqual(
      expect.objectContaining({
        type: "tool-output-available",
        output: "7006652",
      }),
    );
    const text = parts
      .filter((p) => p.type === "text-delta")
      .map((p) => p.delta)
      .join("");
    expect(text).toBe("It is 7006652.");
    expect(types.indexOf("tool-output-available")).toBeLessThan(
      types.indexOf("text-delta"),
    );
  });

  it("sends the system prompt and the customer tools to the model", async () => {
    const scripted = scriptedModel();
    model.current = scripted;
    await (await post({ id: "chat-1", messages: [question] })).text();

    const call = scripted.doStreamCalls[0];
    expect(call.prompt[0]).toMatchObject({ role: "system" });
    // The public chat gets the customer tools: no notes, no web search.
    expect(call.tools?.map((t) => t.name)).toEqual([
      "find",
      "ls",
      "cat",
      "grep",
      "calculator",
      "read_url",
      "hand_off",
    ]);
  });

  it("sends the prompt's live version as one cached system message, recorded on the trace", async () => {
    await query("delete from prompts where name = $1", [PROMPT_NAME]);
    await query("delete from traces");
    // Version 2 gets all the traffic.
    await promptOf(PROMPT_NAME, "seed", SYSTEM_PROMPT);
    await addVersion(PROMPT_NAME, "You are WorkBot, version two.", "A test");
    await setShares(PROMPT_NAME, { 2: 100 });
    const scripted = scriptedModel();
    model.current = traced(scripted);

    await (await post({ id: "chat-1", messages: [question] })).text();

    const system = scripted.doStreamCalls[0].prompt.filter(
      (m) => m.role === "system",
    );
    // No memory and no summary: the prompt alone, never an empty message.
    expect(system).toEqual([
      {
        role: "system",
        content: "You are WorkBot, version two.",
        providerOptions: {
          anthropic: { cacheControl: { type: "ephemeral" } },
        },
      },
    ]);
    const traces = await query<{ prompt: string; name: string }>(
      "select prompt, name from traces",
    );
    expect(traces.length).toBeGreaterThan(0);
    expect(traces.every((t) => t.prompt === "workbot/system@2")).toBe(true);

    await query("delete from prompts where name = $1", [PROMPT_NAME]);
  });

  it("allows 60 seconds, so a long tool loop is not cut off", () => {
    expect(maxDuration).toBe(60);
  });

  it("answers 400 when the body has no id", async () => {
    const response = await post({ messages: [question] });

    expect(response.status).toBe(400);
    const body = BadRequest.parse(await response.json());
    expect(body.issues[0].path).toEqual(["id"]);
  });

  it("answers 400 when a message has no parts", async () => {
    const response = await post({
      id: "chat-1",
      messages: [{ id: "m1", role: "user" }],
    });

    expect(response.status).toBe(400);
    const body = BadRequest.parse(await response.json());
    expect(body.issues[0].code).toBe("invalid_messages");
  });

  it("answers 400 when the body is not JSON", async () => {
    const response = await post("not json");

    expect(response.status).toBe(400);
    expect(BadRequest.parse(await response.json()).issues[0].code).toBe(
      "invalid_json",
    );
  });

  it("answers 400 naming the field when a message is over the cap", async () => {
    const response = await post({
      id: "c1",
      messages: [
        {
          ...question,
          parts: [{ type: "text", text: "x".repeat(MAX_MESSAGE_LENGTH + 1) }],
        },
      ],
    });
    expect(response.status).toBe(400);
    const { issues } = BadRequest.parse(await response.json());
    expect(issues[0].path).toEqual(["messages", 0, "parts", 0, "text"]);
    expect((model.current as MockLanguageModelV4).doStreamCalls).toHaveLength(
      0,
    );
  });

  it("allows 20 messages in 5 minutes and answers the 21st with 429, before any model call", async () => {
    await query("delete from rate_limits");
    try {
      for (let i = 0; i < CHAT_BURST.limit; i++) {
        model.current = scriptedModel();
        const response = await post({ id: `burst-${i}`, messages: [question] });
        expect(response.status).toBe(200);
        await response.text();
      }
      const scripted = scriptedModel();
      model.current = scripted;

      const response = await post({ id: "burst-21", messages: [question] });

      expect(response.status).toBe(429);
      expect(Number(response.headers.get("Retry-After"))).toBeGreaterThan(0);
      expect(Number(response.headers.get("Retry-After"))).toBeLessThanOrEqual(
        300,
      );
      expect(scripted.doStreamCalls).toHaveLength(0);
    } finally {
      await query("delete from rate_limits");
    }
  });

  it("answers 429 with Retry-After, without calling the model, once the caller is over the limit", async () => {
    // This caller (no cookie, no IP) has used up the current hour.
    const hour = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000);
    await query(
      "insert into rate_limits (key, window_start, count) values ('ip:unknown', $1, $2) on conflict (tenant, key, window_start) do update set count = excluded.count",
      [hour.toISOString(), RATE_LIMIT_PER_HOUR],
    );
    try {
      const response = await post({ id: "c1", messages: [question] });
      expect(response.status).toBe(429);
      expect(Number(response.headers.get("Retry-After"))).toBeGreaterThan(0);
      expect(await response.json()).toEqual({
        error: expect.stringContaining("Too many requests"),
      });
      expect((model.current as MockLanguageModelV4).doStreamCalls).toHaveLength(
        0,
      );
    } finally {
      await query("delete from rate_limits");
    }
  });
});
