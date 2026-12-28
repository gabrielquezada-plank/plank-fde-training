import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  BadRequest,
  GenerateFailed,
  MAX_PROMPT_LENGTH,
} from "@/app/api/generate/types";
import { RATE_LIMIT_PER_HOUR } from "@/lib/env";
import { query } from "@/lib/db";
import { createRequest, requestSummary } from "@/lib/requests";

vi.mock("@/lib/auth", async () =>
  (await import("@/lib/fixtures/signed-in")).signedIn(),
);

const model = vi.hoisted(() => ({ current: undefined as unknown }));

vi.mock("@/lib/routing", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/routing")>();
  return { ...actual, modelFor: () => model.current };
});

vi.mock("@/lib/requests", async (orig) => ({
  ...(await orig<typeof import("@/lib/requests")>()),
  requestSummary: vi.fn(),
}));

const { POST } = await import("@/app/api/generate/route");

type StreamPart =
  Awaited<
    ReturnType<MockLanguageModelV4["doStream"]>
  >["stream"] extends ReadableStream<infer Part>
    ? Part
    : never;

const PATCHES = [
  '{"op":"add","path":"/root","value":"page"}\n',
  '{"op":"add","path":"/elements/page","value":{"type":"Page","props":{"title":"Operations","description":null},"children":[]}}\n',
];

/** A model that writes the 2 patches as text, in several deltas. */
function patchModel() {
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream<StreamPart>({
        chunks: [
          { type: "text-start", id: "t1" },
          ...PATCHES.flatMap((line) => [
            { type: "text-delta" as const, id: "t1", delta: line.slice(0, 20) },
            { type: "text-delta" as const, id: "t1", delta: line.slice(20) },
          ]),
          { type: "text-end", id: "t1" },
          {
            type: "finish",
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
          },
        ],
      }),
    }),
  });
}

const post = (body: unknown) =>
  POST(
    new Request("http://localhost/api/generate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

/** The system message the model received. */
const instructions = (mock: MockLanguageModelV4) => {
  const system = mock.doStreamCalls[0].prompt[0];
  return system.role === "system" ? system.content : "";
};

describe("POST /api/generate", () => {
  beforeEach(async () => {
    await query("delete from requests");
    model.current = patchModel();
    vi.mocked(requestSummary).mockImplementation(
      (await vi.importActual<typeof import("@/lib/requests")>("@/lib/requests"))
        .requestSummary,
    );
  });

  it("answers 502 without calling the model when the company numbers can't be read", async () => {
    const mock = patchModel();
    model.current = mock;
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    vi.mocked(requestSummary).mockRejectedValueOnce(new Error("db down"));
    try {
      const response = await post({ prompt: "An operations dashboard" });

      expect(response.status).toBe(502);
      const body = GenerateFailed.parse(await response.json());
      expect(body.error).toBe(
        "WorkBot couldn't read the company numbers. Try again.",
      );
      expect(mock.doStreamCalls).toHaveLength(0);
      expect(consoleError).toHaveBeenCalled();
    } finally {
      consoleError.mockRestore();
    }
  });

  it("streams the model's patches through as text, the first setting /root", async () => {
    const response = await post({ prompt: "An operations dashboard" });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/plain");
    const text = await response.text();
    expect(text).toBe(PATCHES.join(""));
    expect(JSON.parse(text.split("\n")[0])).toEqual({
      op: "add",
      path: "/root",
      value: "page",
    });
  });

  it("puts the catalog and the live numbers in the instructions, not the user message", async () => {
    await createRequest({
      title: "Badge printer out of labels",
      details: "Reception.",
      team: "operations",
      priority: "high",
    });
    const mock = patchModel();
    model.current = mock;

    await (await post({ prompt: "An operations dashboard" })).text();

    const system = instructions(mock);
    expect(system).toContain(
      "use these numbers as they are and never invent figures",
    );
    expect(system).toContain('"total": 1');
    expect(system).toContain("Badge printer out of labels");
    expect(system).toContain("submit_request");
    expect(system).not.toContain("CURRENT PAGE");
    const user = mock.doStreamCalls[0].prompt.at(-1);
    expect(JSON.stringify(user)).toContain("An operations dashboard");
    expect(JSON.stringify(user)).not.toContain("never invent figures");
  });

  it("treats the empty spec useUIStream sends for a fresh page as no edit", async () => {
    const mock = patchModel();
    model.current = mock;

    await (
      await post({
        prompt: "A timeline",
        currentSpec: { root: "", elements: {} },
      })
    ).text();

    expect(instructions(mock)).not.toContain("CURRENT PAGE");
  });

  it("includes the page on screen for an edit", async () => {
    const mock = patchModel();
    model.current = mock;
    const currentSpec = {
      root: "page",
      elements: {
        page: {
          type: "Page",
          props: { title: "Ops", description: null },
          children: ["chart"],
        },
        chart: {
          type: "BarChart",
          props: { data: [], unit: null },
          children: [],
        },
      },
      state: {},
    };

    await (await post({ prompt: "Make the chart a pie", currentSpec })).text();

    const system = instructions(mock);
    expect(system).toContain("CURRENT PAGE");
    expect(system).toContain('"type":"BarChart"');
    expect(system).toContain("Always answer with at least one patch");
    expect(system).toContain("refresh or update");
  });

  it("answers 400 without a prompt, with a malformed spec, or with a body that is not JSON", async () => {
    for (const body of [
      {},
      { prompt: "   " },
      { prompt: "Edit", currentSpec: { elements: {} } },
      "not json",
    ]) {
      const response = await post(body);
      expect(response.status).toBe(400);
      expect(
        BadRequest.parse(await response.json()).issues.length,
      ).toBeGreaterThan(0);
    }
  });

  it("answers 400 naming the prompt when it is over the cap", async () => {
    const response = await post({ prompt: "x".repeat(MAX_PROMPT_LENGTH + 1) });
    expect(response.status).toBe(400);
    const { issues } = BadRequest.parse(await response.json());
    expect(issues[0].path).toEqual(["prompt"]);
  });

  it("answers 429 with Retry-After, without calling the model, once the caller is over the limit", async () => {
    const hour = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000);
    await query(
      "insert into rate_limits (key, window_start, count) values ('visitor:5f0c2a1e-0000-4000-8000-000000000001', $1, $2) on conflict (tenant, key, window_start) do update set count = excluded.count",
      [hour.toISOString(), RATE_LIMIT_PER_HOUR],
    );
    try {
      const response = await POST(
        new Request("http://localhost/api/generate", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: "visitor=5f0c2a1e-0000-4000-8000-000000000001",
          },
          body: JSON.stringify({ prompt: "A dashboard" }),
        }),
      );
      expect(response.status).toBe(429);
      expect(response.headers.get("Retry-After")).toMatch(/^\d+$/);
      expect((model.current as MockLanguageModelV4).doStreamCalls).toHaveLength(
        0,
      );
    } finally {
      await query("delete from rate_limits");
    }
  });
});
