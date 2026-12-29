import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { MockLanguageModelV4 } from "ai/test";
import { afterAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { Invoice } from "@/lib/document-model";
import { zipOf } from "@/lib/fixtures/zip";
import { WORD } from "@/lib/files";
import { docxFrom } from "@/lib/fixtures/docx";
import { pdfOf } from "@/lib/fixtures/pdf";
import { pdfPages, scanned } from "@/lib/pdf";
import {
  content,
  extract,
  fromPath,
  route,
  MAX_FILE_BYTES,
  MAX_TEXT,
} from "@/lib/extract";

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

describe("route", () => {
  const pdf = (...pages: string[]) => ({
    kind: "file" as const,
    data: pdfOf(...pages),
    mediaType: "application/pdf" as const,
  });
  const words =
    "Invoice INV-4471 from Harbor Lane Analytics, due 31 October 2026";

  it("sends a PDF with text as its pages' text", async () => {
    expect(await route(pdf(words, `${words} again`))).toEqual({
      source: {
        kind: "text",
        text: `Page 1\n${words}\n\nPage 2\n${words} again`,
      },
      path: "text",
    });
  });

  it("sends a scan, an unreadable PDF, an image and a forced file as the file", async () => {
    const scan = pdf("");
    const broken = { ...scan, data: new TextEncoder().encode("%PDF-1.7") };
    const image = { ...scan, mediaType: "image/png" as const };
    for (const source of [scan, broken, image]) {
      expect(await route(source)).toEqual({ source, path: "file" });
    }
    const typed = pdf(words);
    expect(await route(typed, "file")).toEqual({ source: typed, path: "file" });
  });
  it("sends a typed cover on a scanned page as the file, so the scan isn't lost", async () => {
    const source = pdf(`${words}\n${words}`, "");
    expect(scanned(await pdfPages(source.data))).toBe(false);
    expect(await route(source)).toEqual({ source, path: "file" });
  });

  it("sends a PDF with more text than the limit as the file, so no page is cut", async () => {
    const page = Array<string>(50).fill("a".repeat(80)).join("\n");
    expect((await route(pdf(page))).path).toBe("text");
    const source = pdf(...Array<string>(MAX_TEXT / 4000).fill(page));
    expect(await route(source)).toEqual({ source, path: "file" });
  });

  it("sends a Word document as its whole text, however long, with its changes marked", async () => {
    const long = "a".repeat(MAX_TEXT + 1);
    const data = docxFrom([long, "[-Delaware-][+California+]"], "A");
    const routed = await route({ kind: "file", data, mediaType: WORD });
    expect(routed).toEqual({
      source: { kind: "word", text: `${long}\n[-Delaware-][+California+]` },
      path: "text",
    });
    const [part] = await content(routed.source);
    expect(part.type === "text" && part.text).toMatch(
      /a\n\[-Delaware-\]\[\+California\+\]$/,
    );
  });

  it("leaves text and web pages alone, with no path", async () => {
    const source = { kind: "text" as const, text: "Hello" };
    expect(await route(source)).toEqual({ source, path: null });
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
    expect(await fromPath(file("renamed.png", "%PDF-1.7"))).toMatchObject({
      mediaType: "application/pdf",
    });
    await expect(
      fromPath(file("c.xlsx", zipOf("xl/workbook.xml"))),
    ).rejects.toThrow(/upload it at \/admin\/sheets/i);
    const large = new Uint8Array(MAX_FILE_BYTES + 1);
    large.set(new TextEncoder().encode("%PDF-1.7"));
    await expect(fromPath(file("large.pdf", large))).rejects.toThrow(
      /over 10 MB/,
    );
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
