import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  BadRequest,
  MAX_TURNS,
  PostResponse,
  VoiceFailed,
} from "@/app/api/voice/types";
import { callName } from "@/lib/calls";
import { query } from "@/lib/db";
import { RATE_LIMIT_PER_HOUR } from "@/lib/env";

vi.mock("@/lib/auth", async () =>
  (await import("@/lib/fixtures/signed-in")).signedIn(),
);

const model = vi.hoisted(() => ({ current: undefined as unknown }));

vi.mock("@/lib/routing", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/routing")>();
  return { ...actual, modelFor: () => model.current };
});

const published = vi.hoisted(() => [] as unknown[]);
vi.mock("@/lib/calls", async (original) => ({
  ...(await original<typeof import("@/lib/calls")>()),
  publish: async (frame: unknown) => void published.push(frame),
}));

const { POST } = await import("@/app/api/voice/route");

/** A model that answers each call with the next of the given JSON values. */
const scripted = (...replies: unknown[]) => {
  let index = 0;
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [
        {
          type: "text",
          text: JSON.stringify(replies[Math.min(index++, replies.length - 1)]),
        },
      ],
      finishReason: { unified: "stop", raw: undefined },
      usage: {
        inputTokens: {
          total: 5,
          noCache: 5,
          cacheRead: undefined,
          cacheWrite: undefined,
        },
        outputTokens: { total: 5, text: 5, reasoning: undefined },
      },
      warnings: [],
    }),
  });
};

const post = (body: unknown, ip = "203.0.113.9") =>
  POST(
    new Request("http://localhost/api/voice", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

const REPORT = {
  role: "caller",
  text: "The badge printer in the warehouse stopped working this morning.",
};

beforeEach(async () => {
  await query("delete from requests");
  await query("delete from events");
  await query("delete from rate_limits");
});

describe("POST /api/voice", () => {
  it("tells the team what was said, under the call's short name, and only for a named call", async () => {
    published.length = 0;
    model.current = scripted({ say: "Who is affected?", done: false });
    await post({ turns: [REPORT] });
    expect(published).toEqual([]);

    const call = crypto.randomUUID();
    await post({ turns: [REPORT], call });
    const name = callName(call);
    expect(call).not.toContain(name);
    expect(published).toEqual([
      { type: "turn", call: name, role: "caller", text: REPORT.text },
      { type: "turn", call: name, role: "workbot", text: "Who is affected?" },
    ]);
    expect((await post({ turns: [REPORT], call: "mine" })).status).toBe(400);
  });

  it("answers 200 with a question while WorkBot needs more", async () => {
    model.current = scripted({ say: "Who is affected?", done: false });

    const response = await post({ turns: [REPORT] });

    expect(response.status).toBe(200);
    expect(PostResponse.parse(await response.json())).toEqual({
      say: "Who is affected?",
    });
    expect(await query("select 1 from events")).toEqual([]);
  });

  it("answers 201 with the filing line and the request, and writes its event", async () => {
    model.current = scripted(
      { say: "Thanks, I'm filing it.", done: true },
      {
        title: "Fix the warehouse badge printer",
        body: "It stopped this morning.",
        team: "operations",
        priority: "high",
      },
    );

    const response = await post({ turns: [REPORT] });

    expect(response.status).toBe(201);
    const body = PostResponse.parse(await response.json());
    expect(body.request).toMatchObject({
      title: "Fix the warehouse badge printer",
      team: "operations",
    });
    expect(body.say).toContain('the operations team as "Fix the warehouse');
    expect(await query("select topic, version, data from events")).toEqual([
      {
        topic: "request.created",
        version: 1,
        data: {
          requestId: body.request?.id,
          team: "operations",
          priority: "high",
          channel: "voice",
          visitor: null,
        },
      },
    ]);
  });

  it("answers 400 for bad input, without calling the model", async () => {
    const generate = vi.fn();
    model.current = new MockLanguageModelV4({ doGenerate: generate });
    for (const body of [
      "not json",
      {},
      { turns: [] },
      { turns: [{ role: "workbot", text: "Hello" }] },
      { turns: [{ role: "manager", text: "Hello" }] },
      { turns: Array.from({ length: MAX_TURNS + 1 }, () => REPORT) },
    ]) {
      const response = await post(body);
      expect(response.status).toBe(400);
      BadRequest.parse(await response.json());
    }
    expect(generate).not.toHaveBeenCalled();
  });

  it("answers 429 over the hourly limit and 502 when the model fails", async () => {
    model.current = new MockLanguageModelV4({
      doGenerate: async () => {
        throw new Error("overloaded");
      },
    });
    const failed = await post({ turns: [REPORT] });
    expect(failed.status).toBe(502);
    VoiceFailed.parse(await failed.json());

    const hour = 60 * 60 * 1000;
    await query(
      "insert into rate_limits (key, window_start, count) values ($1, $2, $3)",
      [
        "ip:203.0.113.10",
        new Date(Math.floor(Date.now() / hour) * hour).toISOString(),
        RATE_LIMIT_PER_HOUR,
      ],
    );
    expect((await post({ turns: [REPORT] }, "203.0.113.10")).status).toBe(429);
  });
});
