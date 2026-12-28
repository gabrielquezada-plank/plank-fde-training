import { generateText, simulateReadableStream, streamText } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { query } from "@/lib/db";
import { callCost } from "@/lib/providers";
import { Session } from "@/lib/session";
import {
  currentTrace,
  failovers,
  recordTrace,
  spend,
  traced,
  traceSummary,
  withTrace,
} from "@/lib/tracing";

beforeEach(async () => {
  await query("delete from traces");
});

const rows = () =>
  query<Record<string, unknown>>(
    `select caller, name, prompt, model, input, output, cached, dollars, ms,
       ok, error
     from traces order by created_at, seq`,
  );

/** 3,000 input tokens: 1,000 uncached, 1,500 read from the cache, 500 written. */
const USAGE = {
  inputTokens: {
    total: 3000,
    noCache: 1000,
    cacheRead: 1500,
    cacheWrite: 500,
  },
  outputTokens: { total: 200, text: 200, reasoning: undefined },
};
// Haiku: $0.1 input, $0.01 cache read, $0.125 cache write, $0.5 output per M.
const DOLLARS = (1000 * 0.1 + 1500 * 0.01 + 500 * 0.125 + 200 * 0.5) / 1e6;

const finish = { unified: "stop" as const, raw: undefined };

function generating() {
  return new MockLanguageModelV4({
    modelId: "claude-haiku-5-5",
    doGenerate: async () => ({
      content: [{ type: "text", text: "Hello." }],
      finishReason: finish,
      usage: USAGE,
      warnings: [],
    }),
  });
}

function streaming(error?: Error) {
  return new MockLanguageModelV4({
    modelId: "claude-haiku-5-5",
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: "stream-start", warnings: [] },
          { type: "text-start", id: "1" },
          { type: "text-delta", id: "1", delta: "Hello." },
          ...(error ? [{ type: "error" as const, error }] : []),
          { type: "text-end", id: "1" },
          { type: "finish", finishReason: finish, usage: USAGE },
        ],
      }),
    }),
  });
}

describe("a trace's error", () => {
  it("is stored with labels where the personal data was", async () => {
    const failing = traced(
      streaming(new Error("Refused: dana@example.com, 4242 4242 4242 4242")),
    );
    await streamText({
      model: failing,
      prompt: "Hi",
      maxRetries: 0,
      onError: () => {},
    }).consumeStream();
    expect((await rows())[0].error).toBe("Refused: [email], [card]");
  });
});

describe("traced", () => {
  it("records a call with its caller, tokens, cached tokens and dollars", async () => {
    await withTrace(
      { caller: "visitor-1", name: "chat", prompt: "workbot/system@1" },
      () => generateText({ model: traced(generating()), prompt: "Hi" }),
    );

    const [row] = await rows();
    expect(row).toMatchObject({
      caller: "visitor-1",
      name: "chat",
      prompt: "workbot/system@1",
      model: "claude-haiku-5-5",
      input: 3000,
      output: 200,
      cached: 1500,
      ok: true,
      error: null,
    });
    expect(row.dollars).toBeCloseTo(DOLLARS, 12);
    expect(row.ms).toEqual(expect.any(Number));
  });

  it("records a stream once it has finished", async () => {
    const result = await withTrace({ caller: "api", name: "generate" }, () =>
      streamText({ model: traced(streaming()), prompt: "Hi" }),
    );
    expect(await result.text).toBe("Hello.");

    const all = await rows();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({
      caller: "api",
      name: "generate",
      input: 3000,
      output: 200,
      cached: 1500,
      ok: true,
    });
    expect(all[0].dollars).toBeCloseTo(DOLLARS, 12);
  });

  it("records a failing call as failed, and it still throws", async () => {
    const failing = new MockLanguageModelV4({
      modelId: "claude-haiku-5-5",
      doGenerate: async () => {
        throw new Error("Overloaded");
      },
    });

    await expect(
      withTrace({ caller: "api", name: "intake" }, () =>
        generateText({ model: traced(failing), prompt: "Hi", maxRetries: 0 }),
      ),
    ).rejects.toThrow("Overloaded");

    expect(await rows()).toEqual([
      expect.objectContaining({
        caller: "api",
        name: "intake",
        ok: false,
        error: "Overloaded",
        input: 0,
        output: 0,
      }),
    ]);
  });

  it("records a stream that carries an error part as failed", async () => {
    const result = withTrace({ caller: "visitor-1", name: "chat" }, () =>
      streamText({
        model: traced(streaming(new Error("Stream broke"))),
        prompt: "Hi",
        onError: () => {},
      }),
    );
    await result.consumeStream();

    expect(await rows()).toEqual([
      expect.objectContaining({
        caller: "visitor-1",
        ok: false,
        error: "Stream broke",
      }),
    ]);
  });

  it("records a stream that fails without an error part, and still throws", async () => {
    const broken = new MockLanguageModelV4({
      modelId: "claude-haiku-5-5",
      doStream: async () => ({
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: "text-start", id: "t" });
            controller.error(new Error("socket closed"));
          },
        }),
      }),
    });

    const { stream } = await traced(broken).doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "Hi" }] }],
    });
    const reader = stream.getReader();
    const reading = (async () => {
      while (!(await reader.read()).done) {
        // Drain the stream until it errors.
      }
    })();
    await expect(reading).rejects.toThrow("socket closed");

    await vi.waitFor(async () => {
      expect(await rows()).toEqual([
        expect.objectContaining({ ok: false, error: "socket closed" }),
      ]);
    });
  });

  it("records a stream that errors with no reason as failed", async () => {
    const broken = new MockLanguageModelV4({
      modelId: "claude-haiku-5-5",
      doStream: async () => ({
        stream: new ReadableStream({
          start(controller) {
            controller.error();
          },
        }),
      }),
    });

    const { stream } = await traced(broken).doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "Hi" }] }],
    });
    await expect(stream.getReader().read()).rejects.toBeUndefined();

    await vi.waitFor(async () => {
      expect(await rows()).toEqual([
        expect.objectContaining({ ok: false, error: "stream error" }),
      ]);
    });
  });

  it("records the upstream's error when cancelling it fails", async () => {
    const stuck = new MockLanguageModelV4({
      modelId: "claude-haiku-5-5",
      doStream: async () => ({
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: "text-start", id: "t" });
          },
          cancel() {
            throw new Error("socket stuck");
          },
        }),
      }),
    });

    const { stream } = await traced(stuck).doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "Hi" }] }],
    });
    const reader = stream.getReader();
    await reader.read();
    await expect(reader.cancel("reader left")).rejects.toThrow("socket stuck");

    await vi.waitFor(async () => {
      expect(await rows()).toEqual([
        expect.objectContaining({ ok: false, error: "socket stuck" }),
      ]);
    });
  });

  it("records a stream its reader cancels as failed, once", async () => {
    const { stream } = await traced(streaming()).doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "Hi" }] }],
    });
    const reader = stream.getReader();
    await reader.read();
    await reader.cancel("reader left");

    await vi.waitFor(async () => {
      expect(await rows()).toEqual([
        expect.objectContaining({ ok: false, error: "stream cancelled" }),
      ]);
    });
  });

  it("records a stream its reader cancels while a read is pending once, as failed", async () => {
    const idle = new MockLanguageModelV4({
      modelId: "claude-haiku-5-5",
      doStream: async () => ({
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: "text-start", id: "t" });
          },
        }),
      }),
    });

    const { stream } = await traced(idle).doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "Hi" }] }],
    });
    const reader = stream.getReader();
    await reader.read();
    const pending = reader.read();
    await reader.cancel("reader left");
    expect((await pending).done).toBe(true);

    await vi.waitFor(async () => {
      expect(await rows()).toEqual([
        expect.objectContaining({ ok: false, error: "stream cancelled" }),
      ]);
    });
  });

  it("records a stream its reader cancels after the finish part as ok", async () => {
    const { stream } = await traced(streaming()).doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "Hi" }] }],
    });
    const reader = stream.getReader();
    let part = await reader.read();
    while (!part.done && part.value.type !== "finish") {
      part = await reader.read();
    }
    await reader.cancel("reader left");

    await vi.waitFor(async () => {
      expect(await rows()).toEqual([
        expect.objectContaining({
          ok: true,
          error: null,
          input: 3000,
          output: 200,
        }),
      ]);
    });
  });

  it("charges a call outside any trace to unknown", async () => {
    await generateText({ model: traced(generating()), prompt: "Hi" });
    expect(await rows()).toEqual([
      expect.objectContaining({ caller: "unknown", name: "call" }),
    ]);
  });
});

describe("withTrace", () => {
  it("keeps what a nested trace doesn't set", () => {
    withTrace({ caller: "visitor-1", name: "chat" }, () => {
      withTrace({ name: "summary" }, () => {
        expect(currentTrace()).toEqual({
          caller: "visitor-1",
          name: "summary",
        });
      });
      expect(currentTrace().name).toBe("chat");
    });
  });
});

describe("recordTrace", () => {
  it("never throws into the call", async () => {
    await expect(
      recordTrace({ caller: "x" } as Parameters<typeof recordTrace>[0]),
    ).resolves.toBeUndefined();
  });
});

describe("callCost", () => {
  it("prices cached input at the model's cache rates", () => {
    expect(
      callCost("claude-sonnet-5-5", {
        input: 1_000_000,
        cacheRead: 1_000_000,
        cacheWrite: 1_000_000,
        output: 1_000_000,
      }),
    ).toBeCloseTo(2 + 0.1 + 2.5 + 10, 10);
    expect(
      callCost("unknown-model", {
        input: 1,
        cacheRead: 0,
        cacheWrite: 0,
        output: 1,
      }),
    ).toBeUndefined();
  });
});

describe("Session.record", () => {
  it("traces a terminal turn, with no dollars on an unpriced provider", async () => {
    const provider = {
      name: "claude-cli",
      models: [{ id: "haiku" }],
      stream: async () => ({ inputTokens: 0, outputTokens: 0 }),
    };
    const session = new Session(provider, "haiku", "You are WorkBot.");

    await session.record("haiku", { inputTokens: 120, outputTokens: 30 });

    expect(await rows()).toEqual([
      expect.objectContaining({
        caller: "terminal",
        name: "chat",
        model: "haiku",
        input: 120,
        output: 30,
        dollars: null,
        ok: true,
      }),
    ]);
  });
});

describe("traceSummary", () => {
  const call = (
    caller: string,
    ms: number,
    dollars: number,
    extra: Partial<Parameters<typeof recordTrace>[0]> = {},
  ) =>
    recordTrace({
      caller,
      name: "chat",
      prompt: "workbot/system@1",
      model: "claude-haiku-5-5",
      input: 1000,
      output: 100,
      cached: 400,
      dollars,
      ms,
      ok: true,
      ...extra,
    });

  it("adds up the calls, errors, spend, cache and latency", async () => {
    await call("visitor-1", 100, 0.002);
    await call("visitor-1", 200, 0.003);
    await call("api", 300, 0.001, { prompt: undefined, name: "intake" });
    await call("api", 400, 0.004, {
      ok: false,
      error: "Overloaded",
      prompt: "workbot/system@2",
    });
    // Older than the window: left out.
    await call("visitor-1", 9000, 1);
    await query(
      `update traces set created_at = now() - interval '2 days' where ms = 9000`,
    );

    const summary = await traceSummary(24);

    expect(summary).toMatchObject({
      hours: 24,
      calls: 4,
      errors: 1,
      cached: 1600,
    });
    expect(summary.dollars).toBeCloseTo(0.01, 10);
    expect(summary.p50).toBeCloseTo(250);
    expect(summary.p95).toBeCloseTo(385);
    // Both callers spent $0.005, so their order is a tie.
    expect(summary.byCaller).toHaveLength(2);
    expect(summary.byCaller).toEqual(
      expect.arrayContaining([
        { caller: "visitor-1", calls: 2, dollars: expect.closeTo(0.005, 10) },
        { caller: "api", calls: 2, dollars: expect.closeTo(0.005, 10) },
      ]),
    );
    expect(summary.byPrompt).toEqual([
      {
        prompt: "workbot/system@1",
        calls: 2,
        dollars: expect.closeTo(0.005, 10),
        p50: 150,
      },
      {
        prompt: "workbot/system@2",
        calls: 1,
        dollars: expect.closeTo(0.004, 10),
        p50: 400,
      },
    ]);
    expect(summary.latest.map(({ ms }) => ms)).toEqual([400, 300, 200, 100]);
    expect(summary.latest[0]).toMatchObject({ ok: false, error: "Overloaded" });
  });

  it("reads an empty window as zeros", async () => {
    expect(await traceSummary(24)).toMatchObject({
      calls: 0,
      errors: 0,
      dollars: 0,
      p50: null,
      p95: null,
      latest: [],
    });
  });
});

describe("spend", () => {
  const call = (name: string, ms: number, dollars: number, prompt?: string) =>
    recordTrace({
      caller: "routes",
      name,
      prompt,
      model: "claude-haiku-5-5",
      input: 100,
      output: 10,
      cached: 0,
      dollars,
      ms,
      ok: true,
    });

  it("counts one context's calls since a moment, with their p95", async () => {
    await call("chat:small", 50, 0.5);
    // An earlier run: a minute back, since a Date keeps only milliseconds.
    await query(
      "update traces set created_at = created_at - interval '1 minute'",
    );
    const [{ now }] = await query<{ now: Date }>("select now() as now");
    for (let ms = 100; ms <= 2000; ms += 100)
      await call("chat:small", ms, 0.01);
    await call("judge", 9000, 1);
    await call("chat:small", 9000, 1, "workbot/system@1");

    const bill = await spend(
      { caller: "routes", name: "chat:small" },
      new Date(now),
    );

    // 20 calls of 100 to 2000 ms: the p95 interpolates to 1905 ms. The
    // earlier call, the judge and the call with a prompt are left out.
    expect(bill.calls).toBe(20);
    expect(bill.dollars).toBeCloseTo(0.2, 6);
    expect(bill.p95).toBeCloseTo(1905, 6);
  });

  it("matches a prompt exactly, and gives null p95 with no calls", async () => {
    const since = new Date(0);
    await call("chat:small", 100, 0.01, "workbot/system@1");

    expect(
      await spend(
        { caller: "routes", name: "chat:small", prompt: "workbot/system@1" },
        since,
      ),
    ).toEqual({ calls: 1, dollars: 0.01, p95: 100 });
    expect(
      await spend({ caller: "routes", name: "triage:small" }, since),
    ).toEqual({ calls: 0, dollars: 0, p95: null });
  });
});

describe("failovers", () => {
  const call = (name: string, model: string, ok: boolean, caller = "web") =>
    recordTrace({
      caller,
      name,
      model,
      input: 100,
      output: ok ? 10 : 0,
      cached: 0,
      ms: 100,
      ok,
      ...(!ok && { error: "Overloaded" }),
    });

  it("counts the failed calls, those the next model answered, and each model's error rate", async () => {
    // A failover: Haiku fails, Sonnet answers the same chat.
    await call("chat", "claude-haiku-5-5", false);
    await call("chat", "claude-sonnet-5-5", true);
    // A failure nothing answered: the next call of the same name failed too.
    await call("triage", "claude-haiku-5-5", false, "api");
    await call("triage", "claude-sonnet-5-5", false, "api");
    // A retry on the same model is not a failover.
    await call("extract", "claude-haiku-5-5", false);
    await call("extract", "claude-haiku-5-5", true);
    // Another caller's success doesn't answer the web's failure.
    await call("summarize", "claude-haiku-5-5", false);
    await call("summarize", "claude-sonnet-5-5", true, "eval");
    // An old failure is out of the window.
    await call("chat", "claude-haiku-5-5", false);
    await query(
      `update traces set created_at = now() - interval '2 days'
       where seq = (select max(seq) from traces)`,
    );

    const result = await failovers(24);

    expect(result.failed).toBe(5);
    expect(result.answered).toBe(1);
    expect(result.models).toEqual([
      { model: "claude-haiku-5-5", calls: 5, failures: 4, rate: 0.8 },
      { model: "claude-sonnet-5-5", calls: 3, failures: 1, rate: 1 / 3 },
    ]);
  });

  it("is all zeros with no calls", async () => {
    expect(await failovers(24)).toEqual({ failed: 0, answered: 0, models: [] });
  });
});
