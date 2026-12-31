import { APICallError } from "@ai-sdk/provider";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { MODEL_UNREACHABLE } from "@/app/api/chat/types";
import { query } from "@/lib/db";
import * as memory from "@/lib/memory";
import { listMemories } from "@/lib/memory";

const visitor = vi.hoisted(() => ({ id: "visitor-1" as string | undefined }));
const models = vi.hoisted(() => ({
  reply: undefined as unknown,
  small: undefined as unknown,
}));
// after() keeps the function alive for this work; here, the test waits for it.
const pending = vi.hoisted(() => [] as Promise<unknown>[]);

vi.mock("@/lib/visitor", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/visitor")>()),
  visitorId: async () => visitor.id,
}));
vi.mock("next/server", () => ({
  after: (work: Promise<unknown>) => pending.push(work),
}));
// An ended reply's copy waits a second for its readers; there are none here.
vi.mock("node:timers/promises", () => ({
  setTimeout: () => new Promise((resolve) => setTimeout(resolve, 5)),
}));
vi.mock("@/lib/routing", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/routing")>()),
  modelFor: (task: string) => (task === "chat" ? models.reply : models.small),
}));

const { POST } = await import("@/app/api/chat/route");

const usage = {
  inputTokens: {
    total: 5,
    noCache: 5,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

type StreamPart =
  Awaited<
    ReturnType<MockLanguageModelV4["doStream"]>
  >["stream"] extends ReadableStream<infer Part>
    ? Part
    : never;

/** The reply model: answers every turn with this text. */
const replyModel = (text: string) =>
  new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream<StreamPart>({
        chunks: [
          { type: "text-start", id: "t1" },
          { type: "text-delta", id: "t1", delta: text },
          { type: "text-end", id: "t1" },
          {
            type: "finish",
            finishReason: { unified: "stop", raw: undefined },
            usage,
          },
        ],
      }),
    }),
  });

/** The small model: returns these facts. */
const smallModel = (memories: unknown[]) =>
  new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text: JSON.stringify({ memories }) }],
      finishReason: { unified: "stop", raw: undefined },
      usage,
      warnings: [],
    }),
  });

const ask = async (text: string) => {
  const response = await POST(
    new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: crypto.randomUUID(),
        messages: [{ id: "m1", role: "user", parts: [{ type: "text", text }] }],
      }),
    }),
  );
  await response.text();
  await Promise.all(pending.splice(0));
  return response;
};

/** Every system message of a call: the prompt, then the note, if any. */
const systemOf = (model: MockLanguageModelV4, call: number) =>
  JSON.stringify(
    model.doStreamCalls[call].prompt.filter((m) => m.role === "system"),
  );

beforeEach(async () => {
  await query("delete from memories");
  await query("delete from rate_limits");
  visitor.id = "visitor-1";
  pending.length = 0;
});

describe("POST /api/chat with memory", () => {
  it("stores what the small model extracts after the reply, and the next conversation's instructions carry it", async () => {
    const reply = replyModel("Noted.");
    const small = smallModel([
      { kind: "people", text: "The person runs the support team." },
      { kind: "preference", text: "The person prefers short answers." },
    ]);
    models.reply = reply;
    models.small = small;

    await ask("I run the support team, and I want short answers.");

    // Facts saved in the same instant share a timestamp, so order is not checked.
    expect((await listMemories("visitor-1")).map((m) => m.text).sort()).toEqual(
      [
        "The person prefers short answers.",
        "The person runs the support team.",
      ],
    );
    expect(JSON.stringify(small.doGenerateCalls[0].prompt)).toContain(
      "I run the support team",
    );
    expect(JSON.stringify(small.doGenerateCalls[0].prompt)).toContain("Noted.");
    expect(systemOf(reply, 0)).not.toContain("earlier conversations");

    await ask("Who approves a refund over $200?");

    expect(systemOf(reply, 1)).toContain("The person prefers short answers.");
    expect(JSON.stringify(small.doGenerateCalls[1].prompt)).toContain(
      "Already known",
    );
  });

  it("reads and keeps nothing for a caller without a visitor id", async () => {
    visitor.id = undefined;
    const reply = replyModel("Hello.");
    const small = smallModel([
      { kind: "case", text: "The person said hello." },
    ]);
    models.reply = reply;
    models.small = small;

    const response = await ask("Hello");

    expect(response.status).toBe(200);
    expect(small.doGenerateCalls).toHaveLength(0);
    expect(await query("select 1 from memories")).toHaveLength(0);
  });

  it("still answers when extraction fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    models.reply = replyModel("Fine.");
    models.small = new MockLanguageModelV4({
      doGenerate: async () => {
        throw new Error("rate limited");
      },
    });

    const response = await ask("I'm on the finance team.");

    expect(response.status).toBe(200);
    expect(await listMemories("visitor-1")).toEqual([]);
  });
  it("still answers when the memories can't be read", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const list = vi
      .spyOn(memory, "listMemories")
      .mockRejectedValue(new Error("db down"));
    const reply = replyModel("Still here.");
    models.reply = reply;
    models.small = smallModel([]);

    const response = await POST(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: crypto.randomUUID(),
          messages: [
            {
              id: "m1",
              role: "user",
              parts: [{ type: "text", text: "What's our refund policy?" }],
            },
          ],
        }),
      }),
    );
    const body = await response.text();
    await Promise.all(pending.splice(0));

    expect(response.status).toBe(200);
    expect(body).toContain("Still here.");
    expect(list).toHaveBeenCalled();
    expect(systemOf(reply, 0)).not.toContain("What you remember");
    expect(error).toHaveBeenCalled();
    list.mockRestore();
    error.mockRestore();
  });

  it("sends one sentence, not the provider's error, when no model answers, and extracts nothing", async () => {
    // Every model of the route is down: the stream fails before it starts.
    models.reply = new MockLanguageModelV4({
      doStream: async () => {
        throw new APICallError({
          message: "Overloaded: provider internals",
          url: "https://api.anthropic.com/v1/messages",
          requestBodyValues: {},
          statusCode: 529,
          isRetryable: false,
        });
      },
    });
    const small = smallModel([{ kind: "people", text: "Never asked." }]);
    models.small = small;
    const extract = vi.spyOn(memory, "extractMemories");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await POST(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: crypto.randomUUID(),
          messages: [
            {
              id: "m1",
              role: "user",
              parts: [{ type: "text", text: "What's our refund policy?" }],
            },
          ],
        }),
      }),
    );
    // The model is called as the body is read, so read it all first.
    const body = await response.text();
    await Promise.all(pending.splice(0));

    expect(body).toContain(MODEL_UNREACHABLE);
    expect(body).not.toContain("provider internals");
    expect(extract).not.toHaveBeenCalled();
    expect(small.doGenerateCalls).toHaveLength(0);
    extract.mockRestore();
    error.mockRestore();
  });
});
