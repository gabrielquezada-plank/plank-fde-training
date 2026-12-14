import { describe, expect, it } from "vitest";

import { bounds } from "@/lib/browser-agent";

/** A fake DNS: these names are private, everything else is public. */
const lookup = async (host: string) =>
  ({
    "intranet.example": ["10.0.0.7"],
    "rebind.example": ["93.184.215.14", "192.168.1.1"],
  })[host] ?? ["93.184.215.14"];

const PORTAL = "https://portal.acme.example/invoices";

describe("bounds", () => {
  it("allows the portal the browser started at, even when it resolves privately", async () => {
    const allowed = bounds("https://intranet.example/login", lookup);
    expect(await allowed("https://intranet.example/login")).toBe(true);
    expect(await allowed("https://intranet.example/invoices?id=4411")).toBe(
      true,
    );
    // Another port on the same host is another site.
    expect(await allowed("https://intranet.example:8443/admin")).toBe(false);
  });

  it("blocks private addresses", async () => {
    const allowed = bounds(PORTAL, lookup);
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
    const allowed = bounds(PORTAL, lookup);
    expect(await allowed("file:///etc/passwd")).toBe(false);
    expect(await allowed("file:///Users/me/.ssh/id_ed25519")).toBe(false);
  });

  it("allows public sites, and addresses that reach no network", async () => {
    const allowed = bounds(PORTAL, lookup);
    expect(await allowed("https://cdn.example/logo.png")).toBe(true);
    expect(await allowed("about:blank")).toBe(true);
    expect(await allowed("data:image/png;base64,iVBORw0KGgo=")).toBe(true);
  });

  it("blocks other schemes and addresses that don't parse", async () => {
    const allowed = bounds(PORTAL, lookup);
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
    const allowed = bounds(start, lookup);
    expect(await allowed(start)).toBe(true);
    expect(await allowed(`${start}#invoice`)).toBe(true);
    expect(await allowed("file:///work/src/lib/fixtures/other.html")).toBe(
      false,
    );
    expect(await allowed("file:///etc/passwd")).toBe(false);
    // A file start doesn't open the machine's servers either.
    expect(await allowed("http://127.0.0.1/")).toBe(false);
  });

  it("blocks a host whose lookup fails", async () => {
    const allowed = bounds(PORTAL, async () => {
      throw new Error("ENOTFOUND");
    });
    expect(await allowed("https://nowhere.example/")).toBe(false);
  });
});
