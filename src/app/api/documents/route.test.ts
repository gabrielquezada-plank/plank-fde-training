import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/documents/route";
import {
  BadRequest,
  NotStarted,
  PostResponse,
} from "@/app/api/documents/types";
import { inngest } from "@/inngest/client";
import { query } from "@/lib/db";
import { RATE_LIMIT_PER_HOUR } from "@/lib/env";
import { WORD } from "@/lib/files";
import { docxOf } from "@/lib/fixtures/docx";
import { fileOf, getItem, listInbox } from "@/lib/inbox";

vi.mock("@/lib/auth", async () =>
  (await import("@/lib/fixtures/signed-in")).signedIn(),
);

const send = vi.spyOn(inngest, "send");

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

/** The body of a 202, and what the inbox kept for it. */
async function accepted(response: Response) {
  expect(response.status).toBe(202);
  const body = PostResponse.parse(await response.json());
  const file = await fileOf(body.id);
  return { body, file: file!, item: (await getItem(body.id))! };
}

beforeEach(async () => {
  send.mockReset();
  send.mockResolvedValue({ ids: [] } as never);
  await query("delete from inbox");
  await query("delete from rate_limits");
});

describe("POST /api/documents", () => {
  it("keeps a document's text, starts its run and answers 202 with the address to follow", async () => {
    const response = await postJson({ text: "From: Priya Shah ..." });

    const { body, file, item } = await accepted(response);
    expect(body).toEqual({
      id: body.id,
      status: "received",
      url: `/api/documents/${body.id}`,
    });
    expect(response.headers.get("location")).toBe(body.url);
    expect(item).toMatchObject({ name: "Pasted text", status: "received" });
    expect(item.uploader).toMatch(/^user:/);
    expect(file.mediaType).toBe("text/plain");
    expect(new TextDecoder().decode(file.bytes)).toBe("From: Priya Shah ...");
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toEqual([
      expect.objectContaining({
        name: "document/received",
        data: { id: body.id, uploader: item.uploader },
      }),
    ]);
  });

  it("keeps a page's address, and leaves reading it to the run", async () => {
    // A public address needs no DNS, and nothing fetches it here.
    const url = "https://93.184.215.14/invoice";
    const { file, item } = await accepted(await postJson({ url }));
    expect(item).toMatchObject({ name: url, mediaType: "text/uri-list" });
    expect(new TextDecoder().decode(file.bytes)).toBe(url);
  });

  it("keeps a PDF, PNG, JPEG or WebP under the type its bytes show", async () => {
    for (const type of Object.keys(SIGNATURES)) {
      const response = await postFile("image/png", "scan.png", signed(type));
      const { file } = await accepted(response);
      expect(file).toMatchObject({ name: "scan.png", mediaType: type });
      expect(file.bytes).toEqual(signed(type));
    }
  });

  it("refuses any other file with the formats it takes, before the rate limit", async () => {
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
    expect(await listInbox()).toHaveLength(0);
    expect(send).not.toHaveBeenCalled();
    expect(await query("select * from rate_limits")).toHaveLength(0);
  });

  it("answers 400 for bad input, and keeps nothing", async () => {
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
    expect(await listInbox()).toHaveLength(0);
    expect(send).not.toHaveBeenCalled();
  });

  it("answers 429 past the hourly limit, and keeps nothing", async () => {
    await accepted(await postJson({ text: "Something" }));
    await query("update rate_limits set count = $1", [RATE_LIMIT_PER_HOUR]);
    expect((await postJson({ text: "Something" })).status).toBe(429);
    expect(await listInbox()).toHaveLength(1);
  });

  it("answers 503 when the engine can't be reached, and marks the row failed", async () => {
    send.mockRejectedValue(new Error("connect ECONNREFUSED 127.0.0.1:8288"));
    const response = await postJson({ text: "Something" });
    expect(response.status).toBe(503);
    NotStarted.parse(await response.json());
    expect(await listInbox()).toEqual([
      expect.objectContaining({ status: "failed" }),
    ]);
  });
});
