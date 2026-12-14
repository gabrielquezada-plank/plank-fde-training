import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { chromeBrowser, findBrowser } from "@/lib/browser-agent";

// A real browser, no model: free, but it needs Chrome or Playwright's
// Chromium on the machine, so it skips without one (as in CI).
describe.runIf(findBrowser())("chromeBrowser live", () => {
  let server: Server;
  let port: number;
  const hits: string[] = [];

  beforeAll(async () => {
    // A server on this machine, to prove the browser never reaches it.
    server = createServer((request, response) => {
      hits.push(request.url ?? "");
      response.end("<h1>Secret admin page</h1>");
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    port = (server.address() as AddressInfo).port;
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it("blocks a request to 127.0.0.1, from a goto and from a page", async () => {
    const blocked: string[] = [];
    const browser = await chromeBrowser("https://example.com/", {
      onBlocked: (url) => blocked.push(url),
    });
    try {
      const target = `http://127.0.0.1:${port}/admin`;
      await expect(browser.goto(target)).rejects.toThrow(/^blocked:/);

      // A page that loads an image from this machine and opens an alert:
      // the image is blocked by the route, the alert is dismissed.
      const page = `<img src="http://127.0.0.1:${port}/pixel.png"><script>alert("hi")</script><p>Loaded</p>`;
      await browser.goto(`data:text/html,${encodeURIComponent(page)}`);
      await browser.wait(500);
      const shot = await browser.screenshot();
      expect(shot.subarray(1, 4).toString()).toBe("PNG");

      expect(blocked).toContain(target);
      expect(blocked).toContain(`http://127.0.0.1:${port}/pixel.png`);
      // The server on this machine never saw a request.
      expect(hits).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 60_000);
});
