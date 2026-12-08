import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { posthogServer } from "@/mcp/posthog";

type Text = { type: "text"; text: string };
type Sent = { url: string; method: string; body?: Record<string, unknown> };

const PROJECT = "https://us.posthog.com/api/projects/801659";

let client: Client;
let sent: Sent[];
let answer: (url: string) => unknown;
let status = 200;

/** A fake fetch that records each call and answers from `answer`. */
async function fakeFetch(url: string, init?: RequestInit) {
  sent.push({
    url,
    method: init?.method ?? "GET",
    body: init?.body ? JSON.parse(String(init.body)) : undefined,
  });
  return new Response(JSON.stringify(answer(url)), { status });
}

/** HogQL's answer: column names and rows of values. */
const rows = (columns: string[], results: unknown[][]) => ({
  columns,
  results,
});

async function call(name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as Text[])[0].text;
  return { isError: result.isError === true, text };
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-08T20:00:00.000Z"));
  sent = [];
  status = 200;
  answer = () => ({});
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await posthogServer({
    host: "https://us.posthog.com",
    projectId: "801659",
    fetch: fakeFetch,
  }).connect(serverSide);
  client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(clientSide);
});

afterEach(async () => {
  await client.close();
  vi.useRealTimers();
});

describe("posthogServer", () => {
  it("offers get-events, get-event-definitions and check-event-fired", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "check-event-fired",
      "get-event-definitions",
      "get-events",
    ]);
  });

  it("get-events queries by name, visitor and window, and drops $ properties", async () => {
    answer = () =>
      rows(
        ["event", "distinct_id", "timestamp", "properties"],
        [
          [
            "request_submitted",
            "visitor-1",
            "2026-12-08T19:55:00.000000Z",
            JSON.stringify({
              requestId: "r1",
              team: "support",
              $geoip_city_name: "Somewhere",
              $lib: "web",
            }),
          ],
        ],
      );
    const result = await call("get-events", {
      event: "request_submitted",
      visitor: "visitor-1",
      minutes: 10,
    });

    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe(`${PROJECT}/query/`);
    expect(sent[0].method).toBe("POST");
    const query = sent[0].body?.query as {
      kind: string;
      query: string;
      values: Record<string, unknown>;
    };
    expect(query.kind).toBe("HogQLQuery");
    // Filters travel as values, never pasted into the query text.
    expect(query.query).toContain("event = {event}");
    expect(query.query).toContain("distinct_id = {visitor}");
    expect(query.query).not.toContain("request_submitted");
    expect(query.values).toEqual({
      after: "2026-12-08T19:50:00.000Z",
      event: "request_submitted",
      visitor: "visitor-1",
    });

    expect(JSON.parse(result.text)).toEqual({
      count: 1,
      events: [
        {
          event: "request_submitted",
          visitor: "visitor-1",
          timestamp: "2026-12-08T19:55:00.000000Z",
          properties: { requestId: "r1", team: "support" },
        },
      ],
    });
  });

  it("get-events without filters looks back 60 minutes", async () => {
    answer = () => rows(["event"], []);
    await call("get-events");
    const query = sent[0].body?.query as {
      query: string;
      values: Record<string, unknown>;
    };
    expect(query.values).toEqual({ after: "2026-12-08T19:00:00.000Z" });
    expect(query.query).not.toContain("{event}");
  });

  it("get-event-definitions lists the names PostHog has seen", async () => {
    answer = () => ({
      results: [
        { name: "request_submitted", last_seen_at: "2026-12-08T19:55:00Z" },
        { name: "$pageview", last_seen_at: null },
      ],
    });
    const result = await call("get-event-definitions");
    expect(sent[0]).toEqual({
      url: `${PROJECT}/event_definitions/?limit=100`,
      method: "GET",
      body: undefined,
    });
    expect(JSON.parse(result.text)).toEqual([
      { name: "request_submitted", lastSeenAt: "2026-12-08T19:55:00Z" },
    ]);
  });

  it("get-event-definitions follows PostHog's pages", async () => {
    const second = `${PROJECT}/event_definitions/?limit=100&offset=100`;
    answer = (url) =>
      url === second
        ? {
            next: null,
            results: [{ name: "request_viewed", last_seen_at: null }],
          }
        : {
            next: second,
            results: [{ name: "request_submitted", last_seen_at: null }],
          };
    const result = await call("get-event-definitions");
    expect(sent.map((s) => s.url)).toEqual([
      `${PROJECT}/event_definitions/?limit=100`,
      second,
    ]);
    expect(
      JSON.parse(result.text).map((d: { name: string }) => d.name),
    ).toEqual(["request_submitted", "request_viewed"]);
  });

  it.each([
    "https://elsewhere.example/steal",
    `${PROJECT}/../../999/event_definitions/`,
    "https://us.posthog.com.elsewhere.example/api/projects/801659/x",
  ])("never follows a page link outside the project: %s", async (link) => {
    answer = () => ({ next: link, results: [] });
    const result = await call("get-event-definitions");
    expect(sent.map((s) => s.url)).toEqual([
      `${PROJECT}/event_definitions/?limit=100`,
    ]);
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/outside the project/);
  });

  it("check-event-fired answers yes in one sentence", async () => {
    answer = () =>
      rows(["count", "last"], [[3, "2026-12-08T19:58:00.000000Z"]]);
    const result = await call("check-event-fired", {
      event: "request_viewed",
      minutes: 10,
    });
    expect(sent[0].body?.query).toMatchObject({
      values: { event: "request_viewed", after: "2026-12-08T19:50:00.000Z" },
    });
    expect(result.text).toBe(
      "Yes: request_viewed was captured 3 times in the last 10 minutes, most recently at 2026-12-08T19:58:00.000000Z.",
    );
  });

  it("check-event-fired answers no in one sentence", async () => {
    answer = () => rows(["count", "last"], [[0, null]]);
    const result = await call("check-event-fired", {
      event: "request_status_changed",
      minutes: 1,
    });
    expect(result.text).toBe(
      "No: request_status_changed was not captured in the last 1 minute.",
    );
  });

  it("returns PostHog's error as a result the model can read", async () => {
    status = 403;
    answer = () => ({ detail: "API key missing required scope 'query:read'" });
    const result = await call("check-event-fired", { event: "x" });
    expect(result).toEqual({
      isError: true,
      text: "PostHog answered 403: API key missing required scope 'query:read'",
    });
  });
});
