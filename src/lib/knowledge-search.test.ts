import { beforeEach, describe, expect, it, vi } from "vitest";

import { query } from "@/lib/db";
import { voyage, type Embedder } from "@/lib/embeddings";
import {
  anchorOf,
  chunksOf,
  find,
  getDocument,
  grep,
  GREP_LIMIT,
  indexKnowledge,
  listDocuments,
  readKnowledge,
  type PlacedDocument,
} from "@/lib/knowledge";

const REFUND_QUESTION =
  "How much can support refund without escalating, and do I need a photo of the damaged shelving?";

/**
 * A fake embedder: each text becomes counts of a few topic words, padded to
 * 1024 numbers, so texts about the same topic land close together. It
 * records every call.
 */
function fakeEmbedder(model = "fake-embed"): Embedder & {
  calls: { texts: string[]; kind: string }[];
} {
  const topics = ["refund", "damage", "laptop", "vpn", "leave", "invoice"];
  const calls: { texts: string[]; kind: string }[] = [];
  return {
    model,
    dimensions: 1024,
    calls,
    async embed(texts, kind) {
      calls.push({ texts, kind });
      return texts.map((text) => {
        const lower = text.toLowerCase();
        const vector = new Array<number>(1024).fill(0);
        topics.forEach((topic, i) => {
          vector[i] = lower.split(topic).length - 1;
        });
        vector[1023] = 0.01; // never all zeros, so cosine is defined
        return vector;
      });
    },
  };
}

const doc = (body: string): PlacedDocument => ({
  title: "Customer refunds",
  slug: "customer-refunds",
  owner: "Support",
  summary: "Refunds.",
  updated: "2026-06-30",
  section: "policies",
  path: "policies/customer-refunds",
  body,
});

beforeEach(async () => {
  await query("delete from chunks");
});

describe("chunksOf", () => {
  it("makes one chunk per ## section, plus the text before the first heading", () => {
    const chunks = chunksOf(
      doc(
        "Customers can return items.\n\n## What agents can approve\n\n- Up to $200\n\n### Store credit\n\nUp to $300.\n\n## Damaged and missing items\n\nAsk for a photo.",
      ),
    );
    expect(chunks.map((c) => [c.id, c.heading, c.position])).toEqual([
      ["policies/customer-refunds#introduction", "Introduction", 0],
      [
        "policies/customer-refunds#what-agents-can-approve",
        "What agents can approve",
        1,
      ],
      [
        "policies/customer-refunds#damaged-and-missing-items",
        "Damaged and missing items",
        2,
      ],
    ]);
    // A ### heading stays inside its ## section.
    expect(chunks[1].text).toBe(
      "- Up to $200\n\n### Store credit\n\nUp to $300.",
    );
    expect(chunks[1]).toMatchObject({
      title: "Customer refunds",
      section: "policies",
      path: "policies/customer-refunds",
    });
  });

  it("skips an empty introduction", () => {
    expect(
      chunksOf(doc("## Only section\n\nText.")).map((c) => c.anchor),
    ).toEqual(["only-section"]);
  });

  it("makes anchors from headings", () => {
    expect(anchorOf("Refunds over $200")).toBe("refunds-over-200");
    expect(anchorOf("Can I change my order?")).toBe("can-i-change-my-order");
  });
});

describe("listDocuments and getDocument", () => {
  it("lists the 52 documents without their bodies", async () => {
    const docs = await listDocuments();
    expect(docs).toHaveLength(52);
    expect(docs[0]).not.toHaveProperty("body");
  });

  it("reads a document by path, and refuses anything else", async () => {
    expect((await getDocument("faq/damaged-item"))?.title).toBe(
      "My item arrived damaged",
    );
    expect(await getDocument("faq/no-such-doc")).toBeUndefined();
    expect(await getDocument("secrets/damaged-item")).toBeUndefined();
    expect(await getDocument("../package")).toBeUndefined();
    expect(await getDocument("faq/damaged-item/extra")).toBeUndefined();
  });
});

describe("indexKnowledge", () => {
  it("indexes every chunk of the 52 documents for word search", async () => {
    const expected = (await readKnowledge()).flatMap(chunksOf).length;
    expect(await indexKnowledge()).toEqual({
      documents: 52,
      chunks: expected,
      model: undefined,
    });
    const [row] = await query<{ count: number; embedded: number }>(
      "select count(*)::int as count, count(embedding)::int as embedded from chunks",
    );
    expect(row).toEqual({ count: expected, embedded: 0 });
  });

  it("is idempotent per document: a rebuild replaces chunks and drops stale ones", async () => {
    const { chunks } = await indexKnowledge();
    await query(
      "update chunks set text = 'edited' where id = 'faq/damaged-item#introduction'",
    );
    await query(
      `insert into chunks (id, path, section, title, heading, anchor, position, text)
       values ('faq/damaged-item#gone', 'faq/damaged-item', 'faq', 'x', 'Gone', 'gone', 9, 'old'),
              ('faq/deleted#intro', 'faq/deleted', 'faq', 'x', 'Intro', 'intro', 0, 'old')`,
    );

    await indexKnowledge();

    const rows = await query<{ id: string; text: string }>(
      "select id, text from chunks where id in ('faq/damaged-item#introduction', 'faq/damaged-item#gone', 'faq/deleted#intro')",
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].text).not.toBe("edited");
    const [{ count }] = await query<{ count: number }>(
      "select count(*)::int as count from chunks",
    );
    expect(count).toBe(chunks);
  });

  it("stores an embedding and its model for every chunk when given an embedder", async () => {
    const embedder = fakeEmbedder();
    await indexKnowledge(embedder);
    const [row] = await query<{ missing: number; models: string }>(
      "select count(*) filter (where embedding is null)::int as missing, string_agg(distinct model, ',') as models from chunks",
    );
    expect(row).toEqual({ missing: 0, models: "fake-embed" });
    expect(embedder.calls.every((c) => c.kind === "document")).toBe(true);
    expect(embedder.calls[0].texts[0]).toMatch(/^.+: .+\n\n/);
  });
});

describe("find", () => {
  it("builds the index on first use and searches by words without an embedder", async () => {
    const result = await find(REFUND_QUESTION);
    expect(result.mode).toBe("words");
    expect(result.hits).toHaveLength(10);
    expect(result.hits[0].id).toBe(
      "policies/customer-refunds#damaged-and-missing-items",
    );
    expect(result.hits[0].score).toBeGreaterThan(0);
    const [{ count }] = await query<{ count: number }>(
      "select count(*)::int as count from chunks",
    );
    expect(count).toBeGreaterThan(52);
  });

  it("ranks chunks that match more of the words first", async () => {
    const { hits } = await find("vpn laptop update");
    expect(hits[0].path).toBe("it/vpn-setup");
  });

  it("searches only the allowed sections, in both modes", async () => {
    const words = await find(REFUND_QUESTION, undefined, ["faq"]);
    expect(words.hits.length).toBeGreaterThan(0);
    expect(words.hits.every((h) => h.section === "faq")).toBe(true);

    const embedder = fakeEmbedder();
    await indexKnowledge(embedder);
    const meaning = await find("refund for damage", embedder, [
      "faq",
      "policies",
    ]);
    expect(meaning.mode).toBe("meaning");
    expect(
      meaning.hits.every((h) => ["faq", "policies"].includes(h.section)),
    ).toBe(true);
  });

  it("searches by meaning when the chunks carry this embedder's embeddings", async () => {
    const embedder = fakeEmbedder();
    await indexKnowledge(embedder);
    embedder.calls.length = 0;

    const result = await find("my vpn won't connect", embedder, undefined, 3);

    expect(result.mode).toBe("meaning");
    expect(embedder.calls).toEqual([
      { texts: ["my vpn won't connect"], kind: "query" },
    ]);
    expect(result.hits).toHaveLength(3);
    // The fake places texts by topic words, so the nearest chunks are the
    // ones about the VPN, whatever document they're in.
    for (const hit of result.hits) {
      expect(`${hit.heading} ${hit.text}`.toLowerCase()).toContain("vpn");
    }
    expect(result.hits[0].score).toBeGreaterThanOrEqual(result.hits[2].score);
  });

  it("falls back to words, without embedding the query, over an index built without embeddings", async () => {
    await indexKnowledge();
    const embedder = fakeEmbedder();

    const result = await find(REFUND_QUESTION, embedder);

    expect(result.mode).toBe("words");
    expect(embedder.calls).toEqual([]);
    expect(result.hits[0].id).toBe(
      "policies/customer-refunds#damaged-and-missing-items",
    );
  });

  it("falls back to words when the index was embedded by another model", async () => {
    await indexKnowledge(fakeEmbedder("old-model"));
    const embedder = fakeEmbedder("new-model");
    expect((await find("refund", embedder)).mode).toBe("words");
    expect(embedder.calls).toEqual([]);
  });

  it("finds nothing for a query with no words, and treats SQL as plain text", async () => {
    expect((await find("  ?! ")).hits).toEqual([]);
    const injected = await find("refund'); drop table chunks; --");
    expect(injected.hits.length).toBeGreaterThan(0);
    const [{ count }] = await query<{ count: number }>(
      "select count(*)::int as count from chunks",
    );
    expect(count).toBeGreaterThan(0);
  });
});

describe("grep", () => {
  it("returns matching lines with their path, heading and line number", async () => {
    const { matches, truncated } = await grep(
      "\\$200",
      "policies/customer-refunds",
    );
    expect(truncated).toBe(false);
    expect(matches[0]).toEqual({
      path: "policies/customer-refunds",
      heading: "What agents can approve",
      line: 5,
      text: "- Refunds up to $200 per order, to the original payment method",
    });
    expect(matches.every((m) => m.path === "policies/customer-refunds")).toBe(
      true,
    );
  });

  it("narrows to a section, and ignores case", async () => {
    const { matches } = await grep("VPN", "it");
    expect(matches.length).toBeGreaterThan(0);
    expect(matches.every((m) => m.path.startsWith("it/"))).toBe(true);
  });

  it("caps its output", async () => {
    const { matches, truncated } = await grep(".");
    expect(matches).toHaveLength(GREP_LIMIT);
    expect(truncated).toBe(true);
  });

  it("explains an invalid pattern or an unknown path", async () => {
    await expect(grep("(unclosed")).rejects.toThrow(/Invalid pattern/);
    await expect(grep("refund", "faq/nope")).rejects.toThrow(
      "There is no document at faq/nope.",
    );
  });

  it("searches only the allowed sections", async () => {
    await expect(grep("VPN", "it", ["faq", "policies"])).rejects.toThrow(
      "There is no document at it.",
    );
  });
});

describe("voyage", () => {
  it("posts the texts in batches with the model and input type, in order", async () => {
    const fetcher = vi.fn(
      async (_url: string | URL | Request, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as { input: string[] };
        return Response.json({
          // Out of order on purpose: the embedder sorts by index.
          data: body.input
            .map((text, index) => ({ index, embedding: [text.length] }))
            .reverse(),
        });
      },
    );
    const embedder = voyage("vk-test", fetcher as typeof fetch);
    const texts = Array.from({ length: 70 }, (_, i) => "x".repeat(i + 1));

    const vectors = await embedder.embed(texts, "document");

    expect(vectors.map((v) => v[0])).toEqual(texts.map((t) => t.length));
    expect(fetcher).toHaveBeenCalledTimes(2);
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe("https://api.voyageai.com/v1/embeddings");
    expect(new Headers(init?.headers).get("authorization")).toBe(
      "Bearer vk-test",
    );
    expect(JSON.parse(String(init?.body))).toMatchObject({
      model: "voyage-3.5",
      input_type: "document",
    });
    expect(embedder).toMatchObject({ model: "voyage-3.5", dimensions: 1024 });
  });

  it("throws with the status when Voyage refuses", async () => {
    const embedder = voyage(
      "bad",
      (async () =>
        new Response("invalid key", { status: 401 })) as typeof fetch,
    );
    await expect(embedder.embed(["a"], "query")).rejects.toThrow(
      "Voyage AI answered 401: invalid key",
    );
  });
});
