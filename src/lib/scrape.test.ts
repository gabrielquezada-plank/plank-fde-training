import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { nextLink, recordsHtml, scrape, Supplier } from "@/lib/scrape";
import { USER_AGENT } from "@/lib/tools/web";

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

  it("skips an anchor whose text holds an out-of-range entity, and finds the next link after it", () => {
    expect(
      nextLink(
        '<a href="/a">&#x110000;</a><a rel="next" href="/p2">2</a>',
        "https://ex.com/",
      ),
    ).toBe("https://ex.com/p2");
  });

  it("decodes valid decimal and hex entities in link text", () => {
    expect(nextLink('<a href="/n">Next &#187;</a>', BASE)).toMatch(/\/n$/);
    expect(nextLink('<a href="/n">Next &#xBB;</a>', BASE)).toMatch(/\/n$/);
  });

  it("skips an href holding a bad entity, like any unparseable href", () => {
    expect(
      nextLink(
        '<a rel="next" href="/a&#x110000;">1</a><a rel="next" href="/p2">2</a>',
        "https://ex.com/",
      ),
    ).toBe("https://ex.com/p2");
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
  // No waiting between pages in tests; one test checks the wait itself.
  delay: 0,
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

describe("being a polite client", () => {
  it("says it is WorkBot in the User-Agent header", async () => {
    const fetch = stubFetch();
    await scrape(BASE, Supplier, pageModel(), { ...web(), fetch });
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(new Headers(init.headers).get("user-agent")).toBe(USER_AGENT);
    expect(USER_AGENT).toBe("WorkBot/1.0 (course project)");
  });

  it("waits between pages, not before the first", async () => {
    const times: number[] = [];
    const fetch = vi.fn(async (url: string | URL | Request) => {
      times.push(Date.now());
      return stubFetch()(url);
    });
    await scrape(BASE, Supplier, pageModel(), {
      ...web(),
      fetch,
      pages: 2,
      delay: 60,
    });
    expect(times).toHaveLength(2);
    expect(times[1] - times[0]).toBeGreaterThanOrEqual(55);
  });
});

describe("recordsHtml", () => {
  it("keeps the main element without its nav, header, footer and aside", () => {
    const html =
      "<body><nav>Menu</nav><header>Site</header><main><header>Suppliers</header><h2>Oak & Co</h2><aside>Ad</aside></main><footer>© 2026</footer></body>";
    expect(recordsHtml(html)).toBe("<h2>Oak & Co</h2>");
  });

  it("uses a page's only article, and the whole page when there are several", () => {
    expect(recordsHtml("<nav>x</nav><article><p>One</p></article>")).toBe(
      "<p>One</p>",
    );
    const listing = "<article>A</article><article>B</article>";
    expect(recordsHtml(listing)).toBe(listing);
  });

  it("drops site chrome from a page without main or article", () => {
    expect(
      recordsHtml("<nav>Menu</nav><table><tr><td>Story</td></tr></table>"),
    ).toBe("<table><tr><td>Story</td></tr></table>");
  });

  it("falls back to the whole page when the rule would leave no text", () => {
    const html = "<header><h1>Oak & Co</h1><p>Mon–Fri</p></header>";
    expect(recordsHtml(html)).toBe(html);
  });

  it("sends the model less: no navigation or footer text", async () => {
    const model = pageModel();
    await scrape(BASE, Supplier, model, web());
    const prompt = JSON.stringify(model.doGenerateCalls[0].prompt);
    expect(prompt).not.toContain("Home");
  });
});

describe("the page cache", () => {
  it("reuses a page's records without fetching it or asking the model again", async () => {
    const cache = new Map();
    const fetch = stubFetch();
    const model = pageModel();
    const first = await scrape(BASE, Supplier, model, {
      ...web(),
      fetch,
      cache,
    });
    const second = await scrape(BASE, Supplier, model, {
      ...web(),
      fetch,
      cache,
    });

    expect(second.items).toEqual(first.items);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(model.doGenerateCalls).toHaveLength(1);
    expect(second.usage).toEqual({ inputTokens: 0, outputTokens: 0 });
  });

  it("follows a cached page's next link to the pages after it", async () => {
    const cache = new Map();
    const model = pageModel();
    await scrape(BASE, Supplier, model, { ...web(), cache });
    const result = await scrape(BASE, Supplier, model, {
      ...web(),
      cache,
      pages: 2,
    });
    expect(result.items.map((s) => s.name)).toEqual(["Oak & Co", "Birch Ltd"]);
    // Only page 2 was new.
    expect(model.doGenerateCalls).toHaveLength(2);
  });
});

describe("Supplier's field descriptions", () => {
  // The schema does the extraction, so its wording is what the model follows.
  const describe_ = (field: keyof typeof Supplier.shape) =>
    Supplier.shape[field].description ?? "";

  it("asks for every way to reach the supplier, the address included", () => {
    expect(describe_("contact")).toMatch(/every way/i);
    expect(describe_("contact")).toMatch(/address/);
    expect(describe_("contact")).toMatch(/phone/);
    expect(describe_("contact")).toMatch(/email/);
    expect(describe_("contact")).not.toMatch(/\bor address\b/);
  });

  it("asks for every hours line, and not pickup times", () => {
    expect(describe_("hours")).toMatch(/every opening-hours line/i);
    expect(describe_("hours")).toMatch(/not pickup/i);
  });

  it("keeps every value as written, and null when the page doesn't say", () => {
    for (const field of ["name", "hours", "contact"] as const) {
      expect(describe_(field)).toMatch(/exactly as the page writes it/);
      expect(describe_(field)).toMatch(/null if not stated/);
    }
  });
});
