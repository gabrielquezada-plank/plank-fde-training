import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  BadRequest,
  DocumentFailed,
  PostResponse,
} from "@/app/api/documents/types";
import { track } from "@/lib/analytics";
import { query } from "@/lib/db";
import { RATE_LIMIT_PER_HOUR } from "@/lib/env";

const model = vi.hoisted(() => ({ current: undefined as unknown }));
vi.mock("@/lib/chat", async (original) => ({
  ...(await original<typeof import("@/lib/chat")>()),
  chatModel: () => model.current,
}));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(async () => {}) }));

const { POST } = await import("@/app/api/documents/route");

/** A model that answers each call with the next of the given JSON values. */
function scripted(...replies: unknown[]) {
  const calls: unknown[] = [];
  let index = 0;
  model.current = new MockLanguageModelV4({
    doGenerate: async ({ prompt }) => {
      calls.push(prompt);
      return {
        content: [{ type: "text", text: JSON.stringify(replies[index++]) }],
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
      };
    },
  });
  return calls;
}

const EMAIL = {
  from: "Priya Shah <priya@northwind.example>",
  to: ["orders@acme-supplies.example"],
  subject: "Order 5521 arrived damaged",
  intent: "complaint",
  actions: ["Send 3 replacements"],
  urgency: "high",
};
const filing = () =>
  scripted(
    { kind: "email" },
    {
      data: EMAIL,
      confidence: Object.keys(EMAIL).map((field) => ({ field, score: 0.9 })),
    },
  );

const IP = "203.0.113.9";
const postJson = (body: unknown) =>
  POST(
    new Request("http://localhost/api/documents", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": IP },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
const postFile = (type: string, name = "scan.png") => {
  const form = new FormData();
  form.set("document", new File([new Uint8Array(16)], name, { type }));
  return POST(
    new Request("http://localhost/api/documents", {
      method: "POST",
      headers: { "x-forwarded-for": IP },
      body: form,
    }),
  );
};

beforeEach(async () => {
  await query("delete from requests");
  await query("delete from rate_limits");
  vi.mocked(track).mockClear();
});

describe("POST /api/documents", () => {
  it("files a document's text and answers 201 with the request and the record", async () => {
    const calls = filing();

    const response = await postJson({ text: "From: Priya Shah ..." });

    expect(response.status).toBe(201);
    const body = PostResponse.parse(await response.json());
    expect(body.request).toMatchObject({
      title: "Complaint: Order 5521 arrived damaged",
      team: "support",
      priority: "high",
    });
    expect(body.document).toMatchObject({
      requestId: body.request.id,
      type: "email",
      name: "Pasted text",
      review: [],
    });
    expect(calls).toHaveLength(2);
    expect(track).toHaveBeenCalledWith(
      "request_submitted",
      expect.objectContaining({ channel: "document" }),
    );
  });

  it("files a PDF or image sent as form data", async () => {
    filing();
    const response = await postFile("image/png", "complaint.png");
    expect(response.status).toBe(201);
    const body = PostResponse.parse(await response.json());
    expect(body.document.name).toBe("complaint.png");
  });

  it("answers 400 for bad input, before any model call", async () => {
    const calls = scripted();
    for (const response of [
      await postJson("{ not json"),
      await postJson({}),
      await postJson({ text: "   " }),
      await postJson({ text: "a", url: "https://example.com" }),
      await postJson({ url: "ftp://example.com/file" }),
      await postJson({ url: "http://10.0.0.5/invoice" }),
      await postFile("text/html", "page.html"),
    ]) {
      expect(response.status).toBe(400);
      expect(BadRequest.parse(await response.json()).issues.length).toBe(1);
    }
    expect(calls).toHaveLength(0);
  });

  it("answers 429 past the hourly limit, and 502 when the model fails", async () => {
    const calls = scripted({ kind: "not-a-kind" }, "x", "x", "x");
    const response = await postJson({ text: "Something" });
    expect(response.status).toBe(502);
    DocumentFailed.parse(await response.json());
    expect(calls.length).toBeGreaterThan(0);

    const hour = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000);
    await query("update rate_limits set count = $1 where window_start = $2", [
      RATE_LIMIT_PER_HOUR,
      hour.toISOString(),
    ]);
    expect((await postJson({ text: "Something" })).status).toBe(429);
  });
});
