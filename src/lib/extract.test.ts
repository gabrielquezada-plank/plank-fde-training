import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { MockLanguageModelV4 } from "ai/test";
import { afterAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { Invoice } from "@/lib/document-model";
import { content, extract, fromPath, looksLike, MAX_TEXT } from "@/lib/extract";

/** A model that answers each call with the next reply, recording prompts. */
function scripted(...replies: string[]) {
  const prompts: { role: string; content: unknown }[][] = [];
  let index = 0;
  const model = new MockLanguageModelV4({
    doGenerate: async ({ prompt }) => {
      prompts.push(prompt as never);
      return {
        content: [
          {
            type: "text",
            text: replies[Math.min(index++, replies.length - 1)],
          },
        ],
        finishReason: { unified: "stop", raw: undefined },
        usage: {
          inputTokens: {
            total: 100,
            noCache: 100,
            cacheRead: undefined,
            cacheWrite: undefined,
          },
          outputTokens: { total: 10, text: 10, reasoning: undefined },
        },
        warnings: [],
      };
    },
  });
  return { model, prompts };
}

const INVOICE = {
  vendor: {
    name: "Acme Supplies Co.",
    address: null,
    email: null,
    phone: null,
  },
  number: "INV-4471",
  issued: "2026-10-01",
  due: "2026-10-31",
  currency: "USD",
  lines: [
    { description: "Shelving", quantity: 4, unitPrice: 310, amount: 1240 },
  ],
  subtotal: 1420,
  tax: 131.35,
  total: 1551.35,
  terms: "Net 30",
};
const scores = (score: (field: string) => number) =>
  Object.keys(Invoice.shape).map((field) => ({ field, score: score(field) }));
const reply = (data: unknown, confidence = scores(() => 0.95)) =>
  JSON.stringify({ data, confidence });

const TEXT = { kind: "text", text: "Invoice INV-4471 from Acme" } as const;

describe("extract", () => {
  it("sends a misfit back with the reason, and accepts the correction", async () => {
    const bad = reply({ ...INVOICE, total: "1,551.35" });
    const { model, prompts } = scripted(bad, reply(INVOICE));

    const result = await extract(TEXT, Invoice, model);

    expect(prompts).toHaveLength(2);
    expect(result.attempts).toBe(2);
    expect(result.data).toEqual(INVOICE);
    // The second call holds the first exchange: the document, the model's
    // own output as an assistant message, then the reason.
    const second = prompts[1].filter((m) => m.role !== "system");
    expect(second.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(JSON.stringify(second[1].content)).toContain("1,551.35");
    const reason = JSON.stringify(second[2].content);
    expect(reason).toContain("That did not match the schema:");
    expect(reason).toMatch(/total/);
    // Both attempts are billed.
    expect(result.usage).toEqual({ inputTokens: 200, outputTokens: 20 });
  });

  it("throws after 3 misses, naming the reason", async () => {
    const { model, prompts } = scripted("{ not json");
    await expect(extract(TEXT, Invoice, model)).rejects.toThrow(
      /after 3 attempts/,
    );
    expect(prompts).toHaveLength(3);
  });

  it("keys the confidence by field and lists the fields under 0.7", async () => {
    const { model } = scripted(
      reply(INVOICE, [
        ...scores((field) => (field === "terms" ? 0.4 : 0.9)).filter(
          (s) => s.field !== "tax",
        ),
        { field: "not-a-field", score: 1 },
      ]),
    );

    const { confidence, review } = await extract(TEXT, Invoice, model);

    expect(confidence.total).toBe(0.9);
    expect(confidence.terms).toBe(0.4);
    expect(confidence).not.toHaveProperty("not-a-field");
    // A field with no score is checked too.
    expect(review).toEqual(["tax", "terms"]);
  });

  it("rethrows what isn't a schema miss", async () => {
    const model = new MockLanguageModelV4({
      doGenerate: async () => {
        throw new Error("overloaded");
      },
    });
    await expect(
      extract(TEXT, z.object({ a: z.string() }), model),
    ).rejects.toThrow("overloaded");
  });
});

describe("content", () => {
  it("reads a page's text through fetchPage", async () => {
    const fetch = (async () =>
      new Response(
        "<html><head><title>Invoice</title></head><body><h1>INV-4471</h1><p>Total $1,551.35</p></body></html>",
        { headers: { "content-type": "text/html" } },
      )) as typeof globalThis.fetch;
    const parts = await content(
      { kind: "url", url: "https://invoices.example/4471" },
      { fetch, lookup: async () => ["93.184.216.34"] },
    );
    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatchObject({ type: "text" });
    const text = (parts[0] as { text: string }).text;
    expect(text).toContain("Title: Invoice");
    expect(text).toContain("Total $1,551.35");
  });

  it("refuses a private address", async () => {
    await expect(
      content(
        { kind: "url", url: "http://10.0.0.5/" },
        { lookup: async () => ["10.0.0.5"] },
      ),
    ).rejects.toThrow();
  });

  it("sends a PDF's bytes as a file part, and cuts long text", async () => {
    const data = Uint8Array.of(0x25, 0x50, 0x44, 0x46);
    expect(
      await content({ kind: "file", data, mediaType: "application/pdf" }),
    ).toEqual([{ type: "file", data, mediaType: "application/pdf" }]);

    const [part] = await content({
      kind: "text",
      text: "x".repeat(MAX_TEXT + 50),
    });
    expect((part as { text: string }).text.length).toBeLessThan(MAX_TEXT + 10);
  });
});

describe("fromPath", () => {
  const dir = mkdtempSync(join(tmpdir(), "workbot-extract-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const file = (name: string, body: string | Uint8Array) => {
    const path = join(dir, name);
    writeFileSync(path, body);
    return path;
  };

  it("reads PDFs and images as files, HTML as text, and the rest as text", async () => {
    expect(await fromPath(file("a.pdf", "%PDF-1.7"))).toMatchObject({
      kind: "file",
      mediaType: "application/pdf",
    });
    expect(await fromPath(file("b.JPG", "x"))).toMatchObject({
      mediaType: "image/jpeg",
    });
    expect(await fromPath(file("c.webp", "x"))).toMatchObject({
      mediaType: "image/webp",
    });
    const html = await fromPath(
      file("d.html", "<title>Memo</title><p>Hello <b>team</b></p>"),
    );
    expect(html).toMatchObject({ kind: "text" });
    const text = (html as { text: string }).text;
    expect(text).toMatch(/^Title: Memo\n/);
    expect(text).toMatch(/Hello\s+team/);
    expect(text).not.toContain("<");
    expect(await fromPath(file("e.txt", "Plain email"))).toEqual({
      kind: "text",
      text: "Plain email",
    });
    expect(await fromPath("https://example.com/x")).toEqual({
      kind: "url",
      url: "https://example.com/x",
    });
  });
});

describe("looksLike", () => {
  const bytes = (...values: (number | string)[]) =>
    new Uint8Array(
      values.flatMap((value) =>
        typeof value === "string"
          ? [...value].map((char) => char.charCodeAt(0))
          : [value],
      ),
    );

  it("knows each media type by its first bytes", () => {
    expect(looksLike(bytes("%PDF-1.7"), "application/pdf")).toBe(true);
    expect(
      looksLike(bytes(0x89, "PNG", 0x0d, 0x0a, 0x1a, 0x0a, 0, 0), "image/png"),
    ).toBe(true);
    expect(looksLike(bytes(0xff, 0xd8, 0xff, 0xe0), "image/jpeg")).toBe(true);
    expect(looksLike(bytes("RIFF", 0, 0, 0, 0, "WEBPVP8 "), "image/webp")).toBe(
      true,
    );
  });

  it("refuses bytes that don't match the claimed type", () => {
    expect(looksLike(bytes("hello"), "application/pdf")).toBe(false);
    expect(looksLike(bytes("%PDF-1.7"), "image/png")).toBe(false);
    expect(looksLike(bytes("RIFF", 0, 0, 0, 0, "WAVE"), "image/webp")).toBe(
      false,
    );
    expect(looksLike(new Uint8Array(), "image/jpeg")).toBe(false);
  });
});
