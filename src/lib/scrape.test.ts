import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { nextLink, scrape, Supplier } from "@/lib/scrape";

const BASE = "https://suppliers.example/list?page=1";

describe("nextLink", () => {
  it.each([
    [
      '<a href="?page=2" rel="next">2</a>',
      "https://suppliers.example/list?page=2",
    ],
    [
      '<link rel="next" href="/list?page=2">',
      "https://suppliers.example/list?page=2",
    ],
    [
      "<a rel='prev next' href='page2.html'>Go</a>",
      "https://suppliers.example/page2.html",
    ],
    [
      '<a href="/list?page=2">Next</a>',
      "https://suppliers.example/list?page=2",
    ],
    [
      '<a href="/list?page=2"> <span>More</span> </a>',
      "https://suppliers.example/list?page=2",
    ],
    ['<a href="/older">older</a>', "https://suppliers.example/older"],
    ['<a href="/p2">›</a>', "https://suppliers.example/p2"],
    ['<a href="/p2">&raquo;</a>', "https://suppliers.example/p2"],
    ['<a href="/p2">Next ›</a>', "https://suppliers.example/p2"],
    [
      '<a href="https://other.example/2#top">next</a>',
      "https://other.example/2",
    ],
    [
      '<a href="/list?page=2&amp;sort=name">next</a>',
      "https://suppliers.example/list?page=2&sort=name",
    ],
  ])("finds %s", (html, expected) => {
    expect(nextLink(html, BASE)).toBe(expected);
  });

  it("prefers rel=next over a link's text", () => {
    expect(
      nextLink('<a href="/text">Next</a><a href="/rel" rel="next">2</a>', BASE),
    ).toBe("https://suppliers.example/rel");
  });

  it.each([
    ['<a href="/next-steps">Read our next steps guide</a>'],
    ['<a href="/about">About</a>'],
    ['<a href="javascript:load()">Next</a>'],
    ['<a href="mailto:a@b.example">more</a>'],
    ["<p>No links at all</p>"],
  ])("finds nothing in %s", (html) => {
    expect(nextLink(html, BASE)).toBeUndefined();
  });
});

/** HTML pages by address, served by a stubbed fetch. */
const SITE: Record<string, string> = {
  "https://suppliers.example/list?page=1":
    '<html><head><title>Suppliers</title></head><body><nav>Home</nav><h2>Oak & Co</h2><p>Mon–Fri 8am–5pm</p><a href="/list?page=2" rel="next">Next</a></body></html>',
  "https://suppliers.example/list?page=2":
    '<html><body><h2>Birch Ltd</h2><p>Call 555-0100</p><a href="/list?page=3">Next ›</a></body></html>',
  "https://suppliers.example/list?page=3":
    '<html><body><p>No suppliers here.</p><a href="/list?page=1">Next</a></body></html>',
};

const stubFetch = () =>
  vi.fn(async (url: string | URL | Request) => {
    const html = SITE[String(url)];
    return html
      ? new Response(html, { headers: { "content-type": "text/html" } })
      : new Response("Not found", { status: 404 });
  });

const supplier = (fields: Partial<Supplier>): Supplier => ({
  name: null,
  hours: null,
  services: null,
  prices: null,
  contact: null,
  ...fields,
});

/** Records the scripted model returns for each page, by address. */
const ANSWERS: Record<string, unknown[]> = {
  "https://suppliers.example/list?page=1": [
    supplier({ name: "Oak & Co", hours: "Mon–Fri 8am–5pm" }),
  ],
  "https://suppliers.example/list?page=2": [
    supplier({ name: "Birch Ltd", contact: "Call 555-0100" }),
  ],
  "https://suppliers.example/list?page=3": [],
};

/**
 * A model that reads the address on the first line of the prompt and
 * answers for that page, so each page gets its own records.
 */
function pageModel(answers: Record<string, unknown> = ANSWERS) {
  return new MockLanguageModelV4({
    modelId: "claude-haiku-5-5",
    doGenerate: async ({ prompt }) => {
      const user = prompt.find((m) => m.role === "user");
      const text =
        user && Array.isArray(user.content) && user.content[0].type === "text"
          ? user.content[0].text
          : "";
      const address = text.split("\n")[0];
      return {
        content: [
          { type: "text", text: JSON.stringify({ items: answers[address] }) },
        ],
        finishReason: { unified: "stop", raw: undefined },
        usage: {
          inputTokens: {
            total: 1000,
            noCache: 1000,
            cacheRead: undefined,
            cacheWrite: undefined,
          },
          outputTokens: { total: 100, text: 100, reasoning: undefined },
        },
        warnings: [],
      };
    },
  });
}

const web = () => ({
  fetch: stubFetch(),
  lookup: async () => ["93.184.215.14"],
});

describe("scrape", () => {
  it("reads one page by default and returns its records in the schema's shape", async () => {
    const model = pageModel();
    const result = await scrape(BASE, Supplier, model, web());

    expect(result.items).toEqual([
      supplier({ name: "Oak & Co", hours: "Mon–Fri 8am–5pm" }),
    ]);
    expect(result.pages).toEqual([BASE]);
    expect(result.usage).toEqual({ inputTokens: 1000, outputTokens: 100 });
    expect(result.cost).toBeGreaterThan(0);

    // The model gets the address first, then the page as text, not HTML.
    const prompt = JSON.stringify(model.doGenerateCalls[0].prompt);
    expect(prompt).toContain(`${BASE}\\nTitle: Suppliers`);
    expect(prompt).toContain("Oak & Co");
    expect(prompt).not.toContain("<h2>");
  });

  it("follows next links up to the page limit, in order, and stops at a loop", async () => {
    const result = await scrape(BASE, Supplier, pageModel(), {
      ...web(),
      pages: 10,
    });
    expect(result.items.map((s) => s.name)).toEqual(["Oak & Co", "Birch Ltd"]);
    // Page 3 has no records and links back to page 1, which isn't read again.
    expect(result.pages).toEqual([
      BASE,
      "https://suppliers.example/list?page=2",
      "https://suppliers.example/list?page=3",
    ]);

    const two = await scrape(BASE, Supplier, pageModel(), {
      ...web(),
      pages: 2,
    });
    expect(two.pages).toHaveLength(2);
  });

  it("caps the records at the limit", async () => {
    const result = await scrape(BASE, Supplier, pageModel(), {
      ...web(),
      pages: 3,
      limit: 1,
    });
    expect(result.items).toHaveLength(1);
    expect(result.pages).toEqual([BASE]);
  });

  it("returns an empty list for a page with no records", async () => {
    const result = await scrape(
      "https://suppliers.example/list?page=3",
      Supplier,
      pageModel(),
      web(),
    );
    expect(result.items).toEqual([]);
  });

  it("throws fetchPage's error, with its status, for a page that isn't there", async () => {
    await expect(
      scrape("https://suppliers.example/missing", Supplier, pageModel(), web()),
    ).rejects.toThrow("https://suppliers.example/missing answered 404.");
  });

  it("throws when the model's answer doesn't fit the schema", async () => {
    const model = pageModel({ [BASE]: [{ name: 42 }] });
    await expect(scrape(BASE, Supplier, model, web())).rejects.toThrow();
  });

  it("refuses bounds that would silently do nothing", async () => {
    for (const bad of [{ pages: 0 }, { limit: -1 }, { chars: 1.5 }]) {
      await expect(
        scrape(BASE, Supplier, pageModel(), { ...web(), ...bad }),
      ).rejects.toThrow(/must be a whole number of 1 or more/);
    }
  });

  it("works with any item schema", async () => {
    const Story = z.object({ title: z.string() });
    const model = pageModel({ [BASE]: [{ title: "A" }, { title: "B" }] });
    const result = await scrape(BASE, Story, model, web());
    expect(result.items).toEqual([{ title: "A" }, { title: "B" }]);
  });
});
