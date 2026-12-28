import { describe, expect, it, vi } from "vitest";

import { bounds, proxyRequest } from "@/lib/browser-agent";

/** A fake DNS: these names are private, everything else is public. */
const lookup = async (host: string) =>
  ({
    "intranet.example": ["10.0.0.7"],
    "rebind.example": ["93.184.215.14", "192.168.1.1"],
  })[host] ?? ["93.184.215.14"];

const PORTAL = "https://portal.acme.example/invoices";

describe("bounds", () => {
  it("allows the portal a person chose, even when it resolves privately", async () => {
    const allowed = bounds("https://intranet.example/login", {
      trusted: true,
      lookup,
    });
    expect(await allowed("https://intranet.example/login")).toBe(true);
    expect(await allowed("https://intranet.example/invoices?id=4411")).toBe(
      true,
    );
    // Another port on the same host is another site.
    expect(await allowed("https://intranet.example:8443/admin")).toBe(false);
  });

  it("blocks private addresses", async () => {
    const allowed = bounds(PORTAL, { trusted: true, lookup });
    for (const url of [
      "http://127.0.0.1:3000/",
      "http://localhost/",
      "http://10.0.0.5/",
      "http://192.168.1.1/router",
      "http://169.254.169.254/latest/meta-data/",
      "http://[::1]/",
      "http://intranet.example/",
      "http://rebind.example/",
    ]) {
      expect(await allowed(url), url).toBe(false);
    }
  });

  it("blocks local files", async () => {
    const allowed = bounds(PORTAL, { trusted: true, lookup });
    expect(await allowed("file:///etc/passwd")).toBe(false);
    expect(await allowed("file:///Users/me/.ssh/id_ed25519")).toBe(false);
  });

  it("allows public sites, and addresses that reach no network", async () => {
    const allowed = bounds(PORTAL, { trusted: true, lookup });
    expect(await allowed("https://cdn.example/logo.png")).toBe(true);
    expect(await allowed("about:blank")).toBe(true);
    expect(await allowed("data:image/png;base64,iVBORw0KGgo=")).toBe(true);
  });

  it("blocks other schemes and addresses that don't parse", async () => {
    const allowed = bounds(PORTAL, { trusted: true, lookup });
    for (const url of [
      "ftp://files.example/",
      "chrome://settings",
      "javascript:alert(1)",
      "not a url",
    ]) {
      expect(await allowed(url), url).toBe(false);
    }
  });

  it("allows exactly the start file when the start is a file, and no other", async () => {
    const start = "file:///work/src/lib/fixtures/legacy-portal.html";
    const allowed = bounds(start, { trusted: true, lookup });
    expect(await allowed(start)).toBe(true);
    expect(await allowed(`${start}#invoice`)).toBe(true);
    expect(await allowed("file:///work/src/lib/fixtures/other.html")).toBe(
      false,
    );
    expect(await allowed("file:///etc/passwd")).toBe(false);
    // A file start doesn't open the machine's servers either.
    expect(await allowed("http://127.0.0.1/")).toBe(false);
  });

  it("gives a start nobody vouched for no exception: not a file, not this machine, not the network", async () => {
    for (const start of [
      "file:///work/.env.local",
      "http://localhost:3000/admin",
      "http://127.0.0.1/",
      "http://169.254.169.254/latest/meta-data/",
      "https://intranet.example/login",
      "http://rebind.example/",
    ]) {
      expect(await bounds(start, { lookup })(start), start).toBe(false);
    }
    expect(await bounds(PORTAL, { lookup })(PORTAL)).toBe(true);
  });

  it("blocks a host whose lookup fails", async () => {
    const allowed = bounds(PORTAL, {
      lookup: async () => {
        throw new Error("ENOTFOUND");
      },
    });
    expect(await allowed("https://nowhere.example/")).toBe(false);
  });
});

describe("proxyRequest", () => {
  it("makes the browser's request with the given fetch and returns the response, unfollowed", async () => {
    const fetch = vi.fn(
      async () =>
        new Response("<p>Hi</p>", {
          status: 200,
          headers: {
            "content-type": "text/html",
            "content-encoding": "gzip",
            "content-length": "99",
          },
        }),
    );
    const response = await proxyRequest(
      {
        url: "https://cdn.example/page",
        method: "GET",
        headers: { accept: "text/html", host: "cdn.example", connection: "x" },
        body: Buffer.from("ignored on GET"),
      },
      fetch,
    );

    expect(response.status).toBe(200);
    expect(response.body.toString()).toBe("<p>Hi</p>");
    // The body is already decoded, so the encoding headers are dropped.
    expect(response.headers).toEqual({ "content-type": "text/html" });

    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://cdn.example/page");
    expect(init).toMatchObject({
      method: "GET",
      redirect: "manual",
      headers: { accept: "text/html" },
      body: undefined,
    });
  });

  it("keeps every cookie a page sets", async () => {
    const headers = new Headers();
    headers.append("set-cookie", "a=1; Path=/");
    headers.append("set-cookie", "b=2; Path=/");
    const response = await proxyRequest(
      { url: "https://portal.example/", method: "GET", headers: {} },
      async () => new Response("", { headers }),
    );
    expect(response.headers["set-cookie"]).toBe("a=1; Path=/\nb=2; Path=/");
  });

  it("hands a redirect back to the browser, so its next hop is checked too", async () => {
    const response = await proxyRequest(
      { url: "https://cdn.example/old", method: "GET", headers: {} },
      async () =>
        new Response(null, {
          status: 302,
          headers: { location: "http://127.0.0.1/admin" },
        }),
    );
    expect(response.status).toBe(302);
    expect(response.headers.location).toBe("http://127.0.0.1/admin");
  });

  it("refuses a private address at connect time, with the real guarded fetch", async () => {
    await expect(
      proxyRequest({ url: "http://127.0.0.1:9/", method: "GET", headers: {} }),
    ).rejects.toThrow();
  });
});
