import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  BadRequest,
  MAX_MESSAGE_LENGTH,
  PostResponse,
  TriageFailed,
} from "@/app/api/intake/types";
import { query } from "@/lib/db";
import { RATE_LIMIT_PER_HOUR } from "@/lib/env";
import { listRequests } from "@/lib/requests";

vi.mock("@/lib/auth", async () =>
  (await import("@/lib/fixtures/signed-in")).signedIn(),
);

const model = vi.hoisted(() => ({ current: undefined as unknown }));

vi.mock("@/lib/routing", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/routing")>();
  return { ...actual, modelFor: () => model.current };
});

const { POST } = await import("@/app/api/intake/route");

/** A model that answers with the given triage. */
const triageModel = (value: unknown) =>
  new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text: JSON.stringify(value) }],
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

const post = (body: unknown, ip = "203.0.113.7") =>
  POST(
    new Request("http://localhost/api/intake", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

const EMAIL =
  "Hi team,\n\nThe badge printer in the lobby ran out of labels on Monday and visitors are waiting.\n\nThanks,\nAna";

beforeEach(async () => {
  await query("delete from requests");
  await query("delete from events");
  await query("delete from rate_limits");
  model.current = triageModel({
    title: "Badge printer out of labels",
    body: "The lobby badge printer has had no labels since Monday.",
    team: "operations",
    priority: "high",
  });
});

describe("POST /api/intake", () => {
  it("triages the message, answers 201 with the request and writes its event", async () => {
    const response = await post({ message: EMAIL });

    expect(response.status).toBe(201);
    const created = PostResponse.parse(await response.json());
    expect(created).toMatchObject({
      title: "Badge printer out of labels",
      team: "operations",
      priority: "high",
    });
    expect((await listRequests()).map((r) => r.id)).toEqual([created.id]);
    expect(await query("select topic, version, data from events")).toEqual([
      {
        topic: "request.created",
        version: 1,
        data: {
          requestId: created.id,
          team: "operations",
          priority: "high",
          channel: "api",
          visitor: null,
        },
      },
    ]);
  });

  it.each([
    ["no message", {}, ["message"], expect.any(String)],
    [
      "a message under 10 characters",
      { message: "  printer " },
      ["message"],
      "A message needs at least 10 characters.",
    ],
    [
      "a message over the limit",
      { message: "x".repeat(MAX_MESSAGE_LENGTH + 1) },
      ["message"],
      "A message can be at most 10,000 characters.",
    ],
  ])(
    "answers 400 for %s, before any model call",
    async (_, body, path, message) => {
      const response = await post(body);

      expect(response.status).toBe(400);
      const { issues } = BadRequest.parse(await response.json());
      expect(issues[0].path).toEqual(path);
      expect(issues[0].message).toEqual(message);
      expect(await listRequests()).toEqual([]);
      expect(await query("select 1 from events")).toEqual([]);
    },
  );

  it("answers 400 for a body that isn't JSON", async () => {
    const response = await post("{not json");
    expect(response.status).toBe(400);
    expect(BadRequest.parse(await response.json()).issues[0].code).toBe(
      "invalid_json",
    );
  });

  it("logs the failure and answers 502 and stores nothing when the triage is invalid", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    model.current = triageModel({ title: "x", body: "y", team: "design" });
    const response = await post({ message: EMAIL });

    expect(response.status).toBe(502);
    TriageFailed.parse(await response.json());
    expect(logged).toHaveBeenCalledWith(
      "POST /api/intake:",
      expect.stringContaining("No object generated"),
    );
    logged.mockRestore();
    expect(await listRequests()).toEqual([]);
    expect(await query("select 1 from events")).toEqual([]);
  });

  it("answers 429 with Retry-After, without calling the model, once the caller is over the limit", async () => {
    const hour = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000);
    await query(
      "insert into rate_limits (key, window_start, count) values ('ip:198.51.100.9', $1, $2)",
      [hour.toISOString(), RATE_LIMIT_PER_HOUR],
    );
    const response = await post({ message: EMAIL }, "198.51.100.9");

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toMatch(/^\d+$/);
    expect((model.current as MockLanguageModelV4).doGenerateCalls).toHaveLength(
      0,
    );
    expect(await listRequests()).toEqual([]);
  });
});
