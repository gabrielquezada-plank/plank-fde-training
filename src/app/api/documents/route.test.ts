import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  BadRequest,
  DocumentFailed,
  PostResponse,
} from "@/app/api/documents/types";
import { track } from "@/lib/analytics";
import { query } from "@/lib/db";
import { WORD } from "@/lib/files";
import { docxOf } from "@/lib/fixtures/docx";
import { RATE_LIMIT_PER_HOUR } from "@/lib/env";

vi.mock("@/lib/auth", async () =>
  (await import("@/lib/fixtures/signed-in")).signedIn(),
);

const model = vi.hoisted(() => ({ current: undefined as unknown }));
vi.mock("@/lib/routing", async (original) => ({
  ...(await original<typeof import("@/lib/routing")>()),
  modelFor: () => model.current,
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
/** The first bytes of each accepted type, padded out to 16 bytes. */
const SIGNATURES: Record<string, Buffer> = {
  "application/pdf": Buffer.from("%PDF-1.4", "latin1"),
  "image/png": Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  "image/jpeg": Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  "image/webp": Buffer.concat([
    Buffer.from("RIFF", "latin1"),
    Buffer.alloc(4),
    Buffer.from("WEBP", "latin1"),
  ]),
};
const signed = (type: string): Uint8Array<ArrayBuffer> =>
  new Uint8Array(
    Buffer.concat([SIGNATURES[type] ?? Buffer.alloc(0), Buffer.alloc(16)]),
  );

const postFile = (
  type: string,
  name = "scan.png",
  bytes: Uint8Array<ArrayBuffer> = signed(type),
) => {
  const form = new FormData();
  form.set("document", new File([bytes], name, { type }));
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

  it("files a PDF, PNG, JPEG or WebP by its bytes", async () => {
    for (const type of Object.keys(SIGNATURES)) {
      filing();
      const response = await postFile(type, `scan.${type.split("/")[1]}`);
      expect(response.status).toBe(201);
      PostResponse.parse(await response.json());
    }
  });

  it("reads a PDF renamed .png as a PDF", async () => {
    const calls = filing();
    const response = await postFile(
      "image/png",
      "invoice.png",
      signed("application/pdf"),
    );
    expect(response.status).toBe(201);
    expect(JSON.stringify(calls[0])).toContain('"application/pdf"');
  });

  it("refuses any other file with the formats it takes, before the rate limit and any model call", async () => {
    const calls = filing();
    const text = (value: string) => new Uint8Array(Buffer.from(value));
    const other = "isn't a PDF, PNG, JPEG, WebP, or Word file.";

    for (const [name, bytes, problem] of [
      ["contract.docx", text("just some text"), other],
      // Opens as a zip does, and isn't one.
      ["broken.docx", text("PK\x03\x04 broken"), other],
      // A zip with a document in it, which isn't XML.
      ["bad.docx", docxOf("<w:p>"), "is a Word file WorkBot can't open."],
      ["scan.png", new Uint8Array(16), other],
    ] as const) {
      const response = await postFile(WORD, name, bytes);
      expect(response.status).toBe(400);
      expect(BadRequest.parse(await response.json()).issues).toEqual([
        {
          code: "invalid_value",
          path: ["document"],
          message: `${name} ${problem}`,
        },
      ]);
    }
    expect(calls).toHaveLength(0);
    expect(await query("select * from rate_limits")).toHaveLength(0);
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
