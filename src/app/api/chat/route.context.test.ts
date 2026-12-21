import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it, vi } from "vitest";

const models = vi.hoisted(() => ({
  reply: undefined as unknown,
  small: undefined as unknown,
}));

vi.mock("@/lib/visitor", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/visitor")>()),
  visitorId: async () => undefined,
}));
// A small budget, so a few messages go over it.
vi.mock("@/lib/env", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/env")>()),
  CONTEXT_BUDGET: 60,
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

const replyModel = () =>
  new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream<StreamPart>({
        chunks: [
          { type: "text-start", id: "t1" },
          { type: "text-delta", id: "t1", delta: "Done." },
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

const smallModel = (behavior: () => string) =>
  new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text: behavior() }],
      finishReason: { unified: "stop", raw: undefined },
      usage,
      warnings: [],
    }),
  });

const message = (id: string, role: "user" | "assistant", text: string) => ({
  id,
  role,
  parts: [{ type: "text", text }],
});

const longChat = [
  message("u0", "user", "My order number is 4411. FIRST"),
  message("a0", "assistant", `MIDDLE ${"a".repeat(400)}`),
  message("u1", "user", `MIDDLE ${"b".repeat(400)}`),
  message("a1", "assistant", "Noted."),
  message("u2", "user", "What was my order number? NEWEST"),
];

const post = (messages: unknown[]) =>
  POST(
    new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: "long", messages }),
    }),
  );

describe("POST /api/chat over the context budget", () => {
  it("sends the first and newest messages, with a summary of the rest in the instructions", async () => {
    const reply = replyModel();
    const small = smallModel(() => "The person shared details about a refund.");
    models.reply = reply;
    models.small = small;

    const response = await post(longChat);
    await response.text();

    expect(response.status).toBe(200);
    expect(small.doGenerateCalls).toHaveLength(1);
    // The prompt, then the summary in a second system message.
    const [, system, ...sent] = reply.doStreamCalls[0].prompt;
    expect(system.role).toBe("system");
    expect(JSON.stringify(system)).toContain(
      "Earlier in this conversation: The person shared details about a refund.",
    );
    const sentText = JSON.stringify(sent);
    expect(sentText).toContain("FIRST");
    expect(sentText).toContain("NEWEST");
    expect(sentText).not.toContain("MIDDLE");
  });

  it("makes no summary call within budget", async () => {
    const reply = replyModel();
    const small = smallModel(() => "unused");
    models.reply = reply;
    models.small = small;

    await (await post([message("u0", "user", "Hi")])).text();

    expect(small.doGenerateCalls).toHaveLength(0);
    expect(JSON.stringify(reply.doStreamCalls[0].prompt[0])).not.toContain(
      "Earlier in this conversation",
    );
  });

  it("still answers from what fits when the summary fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const reply = replyModel();
    models.reply = reply;
    models.small = smallModel(() => {
      throw new Error("rate limited");
    });

    const response = await post(longChat);
    await response.text();

    expect(response.status).toBe(200);
    expect(JSON.stringify(reply.doStreamCalls[0].prompt)).not.toContain(
      "MIDDLE",
    );
  });
});
