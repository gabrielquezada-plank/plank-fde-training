import { describe, expect, it, vi } from "vitest";

import {
  MAX_BYTES,
  MAX_CHARS,
  extractText,
  fetchPage,
  guardedLookup,
  isPrivateAddress,
  readPage,
  searchWeb,
} from "@/lib/tools/web";

/** Every public name resolves to a documentation address. */
const publicLookup = async () => ["93.184.215.14"];

function html(body: string, init: ResponseInit = {}) {
  return new Response(body, {
    status: 200,
    headers: { "content-type": "text/html" },
    ...init,
  });
}

describe("readPage", () => {
  it("returns a page's title and text", async () => {
    const fetch = vi.fn(async () =>
      html(
        "<html><head><title>Refunds &amp; returns</title><style>p{}</style></head>" +
          "<body><script>alert(1)</script><h1>Refunds</h1><p>Up to <b>$200</b>.</p>" +
          "<ul><li>One</li><li>Two</li></ul></body></html>",
      ),
    );
    const page = await readPage("https://example.com/refunds", {
      fetch,
      lookup: publicLookup,
    });
    expect(page).toEqual({
      url: "https://example.com/refunds",
      title: "Refunds & returns",
      text: "Refunds\nUp to $200.\nOne\nTwo",
    });
    expect(fetch).toHaveBeenCalledWith(
      new URL("https://example.com/refunds"),
      expect.objectContaining({ redirect: "manual" }),
    );
  });

  it.each([
    ["file:///etc/passwd", /only http and https/],
    ["ftp://example.com/", /only http and https/],
    ["http://localhost:3000/", /not a public host/],
    ["http://app.localhost/", /not a public host/],
    ["http://metadata.google.internal/", /not a public host/],
    ["http://127.0.0.1/", /resolves to 127.0.0.1/],
    ["http://10.1.2.3/", /resolves to 10.1.2.3/],
    ["http://172.20.0.1/", /resolves to 172.20.0.1/],
    ["http://192.168.1.1/", /resolves to 192.168.1.1/],
    ["http://100.64.0.1/", /resolves to 100.64.0.1/],
    ["http://169.254.169.254/latest/meta-data", /resolves to 169.254.169.254/],
    ["http://[::1]/", /resolves to ::1/],
  ])("refuses %s before fetching", async (address, error) => {
    const fetch = vi.fn();
    await expect(
      readPage(address, { fetch, lookup: publicLookup }),
    ).rejects.toThrow(error);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("refuses a public name that resolves to a private address", async () => {
    const fetch = vi.fn();
    await expect(
      readPage("https://sneaky.example/", {
        fetch,
        lookup: async () => ["93.184.215.14", "10.0.0.5"],
      }),
    ).rejects.toThrow(/resolves to 10.0.0.5/);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("checks every redirect hop", async () => {
    const fetch = vi.fn(async () =>
      html("", {
        status: 302,
        headers: { location: "http://169.254.169.254/latest/meta-data" },
      }),
    );
    await expect(
      readPage("https://example.com/", { fetch, lookup: publicLookup }),
    ).rejects.toThrow(/169.254.169.254/);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("follows a public redirect", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        html("", { status: 301, headers: { location: "/moved" } }),
      )
      .mockResolvedValueOnce(html("<p>Here</p>"));
    const page = await readPage("https://example.com/old", {
      fetch,
      lookup: publicLookup,
    });
    expect(page.url).toBe("https://example.com/moved");
    expect(page.text).toBe("Here");
  });

  it("reads at most 512 KB of a body", async () => {
    let pulled = 0;
    const chunk = new TextEncoder().encode("a".repeat(64 * 1024));
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += chunk.length;
        if (pulled > 4 * MAX_BYTES) controller.close();
        else controller.enqueue(chunk);
      },
    });
    const page = await readPage("https://example.com/huge", {
      fetch: async () => new Response(body),
      lookup: publicLookup,
    });
    // The reader stops once it has 512 KB, far before the 2 MB on offer.
    expect(pulled).toBeLessThanOrEqual(MAX_BYTES + chunk.length * 2);
    expect(page.text.length).toBe(MAX_CHARS);
  });
});

describe("guardedLookup", () => {
  // What net.connect calls when it opens the socket.
  function connectLookup(addresses: string[], all: boolean) {
    const lookup = guardedLookup(async () =>
      addresses.map((address) => ({
        address,
        family: address.includes(":") ? 6 : 4,
      })),
    );
    return new Promise<unknown>((resolve, reject) =>
      lookup("rebinding.example", { all }, (error, address, family) =>
        error ? reject(error) : resolve(all ? address : { address, family }),
      ),
    );
  }

  it("refuses a name that resolves to a private address at connect time", async () => {
    await expect(connectLookup(["169.254.169.254"], false)).rejects.toThrow(
      /resolves to 169.254.169.254/,
    );
    await expect(
      connectLookup(["93.184.215.14", "10.0.0.5"], true),
    ).rejects.toThrow(/resolves to 10.0.0.5/);
  });

  it("passes public addresses through", async () => {
    expect(await connectLookup(["93.184.215.14"], false)).toEqual({
      address: "93.184.215.14",
      family: 4,
    });
    expect(await connectLookup(["93.184.215.14"], true)).toEqual([
      { address: "93.184.215.14", family: 4 },
    ]);
  });
});

describe("extractText", () => {
  it("caps the text at 8,000 characters", () => {
    const { text } = extractText(`<p>${"word ".repeat(5_000)}</p>`);
    expect(text.length).toBe(MAX_CHARS);
  });

  it("leaves an invalid code point as typed instead of throwing", () => {
    expect(extractText("<p>a &#99999999; b</p>").text).toBe("a &#99999999; b");
  });

  it("decodes hex entities, in either case of the x", () => {
    expect(extractText("<p>it&#x27;s &#X41;</p>").text).toBe("it's A");
  });
});

describe("isPrivateAddress", () => {
  it.each([
    ["8.8.8.8", false],
    ["100.63.255.255", false],
    ["100.128.0.1", false],
    ["172.32.0.1", false],
    ["2606:4700::1111", false],
    ["0.0.0.0", true],
    ["fd12::1", true],
    ["fe80::1", true],
    ["::ffff:192.168.0.1", true],
  ])("%s → %s", (address, expected) => {
    expect(isPrivateAddress(address)).toBe(expected);
  });
});

describe("searchWeb", () => {
  it("sends the query and key to Brave and returns the results", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      Response.json({
        web: {
          results: [
            {
              title: "Refund policy",
              url: "https://example.com/refunds",
              description: "Refunds up to <strong>$200</strong>.",
            },
          ],
        },
      }),
    );
    const results = await searchWeb("refund limit", {
      key: "brave-test-key",
      fetch,
    });

    const [url, init] = fetch.mock.calls[0];
    expect(String(url)).toBe(
      "https://api.search.brave.com/res/v1/web/search?q=refund+limit&count=5",
    );
    expect(init?.headers).toEqual({
      accept: "application/json",
      "x-subscription-token": "brave-test-key",
    });
    expect(results).toEqual([
      {
        title: "Refund policy",
        url: "https://example.com/refunds",
        snippet: "Refunds up to $200.",
      },
    ]);
  });

  it("throws when Brave answers with an error", async () => {
    await expect(
      searchWeb("x", {
        key: "k",
        fetch: async () => new Response("", { status: 401 }),
      }),
    ).rejects.toThrow("Brave Search answered 401.");
  });
});

describe("fetchPage", () => {
  it("returns the raw HTML and the address it was finally read from", async () => {
    const fetch = vi.fn(async (url: string | URL | Request) =>
      String(url).endsWith("/old")
        ? new Response(null, { status: 301, headers: { location: "/new" } })
        : html("<p>Here</p>"),
    );
    expect(
      await fetchPage("https://example.com/old", {
        fetch,
        lookup: publicLookup,
      }),
    ).toEqual({ url: "https://example.com/new", html: "<p>Here</p>" });
  });

  it("refuses a private address and a redirect to one, before fetching it", async () => {
    const fetch = vi.fn(
      async () =>
        new Response(null, {
          status: 302,
          headers: { location: "http://10.0.0.5/admin" },
        }),
    );
    await expect(
      fetchPage("http://127.0.0.1/", { fetch, lookup: publicLookup }),
    ).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();

    await expect(
      fetchPage("https://example.com/", {
        fetch,
        lookup: async (host) =>
          host === "10.0.0.5" ? ["10.0.0.5"] : ["93.184.215.14"],
      }),
    ).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("throws with the status for a page that isn't there", async () => {
    await expect(
      fetchPage("https://example.com/gone", {
        fetch: async () => html("Not found", { status: 404 }),
        lookup: publicLookup,
      }),
    ).rejects.toThrow("https://example.com/gone answered 404.");
  });
});

describe("extractText's limit", () => {
  it("cuts to the given number of characters", () => {
    expect(extractText("<p>abcdefghij</p>", 4).text).toBe("abcd");
  });
});
