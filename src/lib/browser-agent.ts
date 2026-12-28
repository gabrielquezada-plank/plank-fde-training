import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  chromium,
  type BrowserContext,
  type Page,
  type Browser as PlaywrightBrowser,
} from "playwright-core";

import { assertPublic, defaultLookup, guardedFetch } from "@/lib/tools/web";

/**
 * A browser an agent can drive, through a small interface it can call, kept
 * in bounds so it can't reach anything on this machine or the private
 * network. Server-only: it starts a real browser process.
 */

/** The 9 things an agent can do with a browser. */
export type Browser = {
  /** Loads an address; throws "page did not load" or "blocked" on failure. */
  goto(url: string): Promise<void>;
  /** The visible page as a PNG. */
  screenshot(): Promise<Buffer>;
  /** Clicks at x and y, in pixels from the top left of the viewport. */
  click(x: number, y: number): Promise<void>;
  /** Types text into whatever has focus. */
  type(text: string): Promise<void>;
  /** Presses one key, such as Enter, Escape or Tab. */
  press(key: string): Promise<void>;
  /** Scrolls by dx and dy pixels. */
  scroll(dx: number, dy: number): Promise<void>;
  /** Waits ms milliseconds, for a page to finish loading or animating. */
  wait(ms: number): Promise<void>;
  /** The current page's address. */
  url(): string;
  close(): Promise<void>;
};

/** The fixed viewport: the model reads click coordinates off screenshots. */
export const VIEWPORT = { width: 1024, height: 768 } as const;

/** Addresses that carry their content inline and reach no network. */
const INLINE = new Set(["about:", "data:", "blob:"]);

/**
 * The rule for every request the browser makes. Allowed: inline addresses
 * (about:blank, data: and blob:), which reach no network, and http or https
 * addresses whose host resolves only to public addresses, by readPage's rule.
 * Everything else is blocked: files, localhost, private, loopback and
 * link-local addresses, and other schemes. Only a start that a person chose
 * (trusted) is let through whatever it is: its site (same scheme, host and
 * port), even an internal portal, or exactly that file.
 */
export function bounds(
  start: string,
  {
    trusted = false,
    lookup = defaultLookup,
  }: Pick<ChromeOptions, "trusted" | "lookup"> = {},
): (url: string) => Promise<boolean> {
  const home = new URL(start);
  return async (address) => {
    let url: URL;
    try {
      url = new URL(address);
    } catch {
      return false;
    }
    if (INLINE.has(url.protocol)) return true;
    if (url.protocol === "file:") {
      return trusted && home.protocol === "file:" && samePath(url, home);
    }
    if (trusted && url.origin === home.origin) return true;
    try {
      await assertPublic(url, lookup);
      return true;
    } catch {
      return false;
    }
  };
}

const samePath = (a: URL, b: URL) => {
  try {
    return fileURLToPath(a) === fileURLToPath(b);
  } catch {
    return false;
  }
};

/** Where Google Chrome usually lives, by platform. */
const CHROME_PATHS = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
];

/**
 * A browser to run: the machine's Google Chrome, or else the Chromium that
 * `pnpm exec playwright-core install chromium` downloads. Undefined when neither
 * is installed.
 */
export function findBrowser():
  { channel: "chrome" } | { executablePath: string } | undefined {
  if (CHROME_PATHS.some((p) => existsSync(p))) return { channel: "chrome" };
  try {
    const path = chromium.executablePath();
    if (path && existsSync(path)) return { executablePath: path };
  } catch {
    // Playwright has no Chromium downloaded.
  }
  return undefined;
}

/** A request the browser wants made, and the response to hand it back. */
export type ProxiedRequest = {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: Buffer | null;
};
export type ProxiedResponse = {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
};

/** Headers that describe the connection, not the content, and don't pass. */
const HOP_HEADERS = new Set([
  "connection",
  "content-encoding",
  "content-length",
  "keep-alive",
  "transfer-encoding",
  "host",
]);

/**
 * Makes one of the browser's requests with WorkBot's guarded fetch instead
 * of Chromium's own network, so the address actually connected to is
 * checked, not one looked up earlier: a host that answers a public address
 * to the check and a private one at connect time (DNS rebinding) is refused.
 * Redirects come back to the browser unfollowed, so each hop passes the
 * route again.
 */
export async function proxyRequest(
  request: ProxiedRequest,
  fetch: typeof globalThis.fetch = guardedFetch,
): Promise<ProxiedResponse> {
  const headers = Object.fromEntries(
    Object.entries(request.headers).filter(
      ([name]) => !HOP_HEADERS.has(name.toLowerCase()),
    ),
  );
  const response = await fetch(request.url, {
    method: request.method,
    headers,
    body:
      request.method === "GET" || request.method === "HEAD"
        ? undefined
        : request.body
          ? new Uint8Array(request.body)
          : undefined,
    redirect: "manual",
  });
  const out: Record<string, string> = {};
  // fetch has already decoded the body, so the encoding headers no longer
  // describe it.
  response.headers.forEach((value, name) => {
    if (!HOP_HEADERS.has(name.toLowerCase())) out[name] = value;
  });
  // One header per cookie, which Playwright takes as lines.
  const cookies = response.headers.getSetCookie();
  if (cookies.length) out["set-cookie"] = cookies.join("\n");
  return {
    status: response.status,
    headers: out,
    body: Buffer.from(await response.arrayBuffer()),
  };
}

export type ChromeOptions = {
  /**
   * Whether a person chose the start. Never set it for one a model chose:
   * what the model reads can tell it to open this machine's own addresses.
   */
  trusted?: boolean;
  lookup?: (hostname: string) => Promise<string[]>;
  /** The fetch that makes requests outside a trusted start; tests pass a fake. */
  fetch?: typeof globalThis.fetch;
  /** Called with each request the bounds block. */
  onBlocked?: (url: string) => void;
};

/**
 * Starts a headless browser at start, 1024 by 768, inside bounds(start, options).
 * The route sits on the context, not the page, so every request is checked,
 * whether a goto, a click, a redirect, an embedded image or a popup makes
 * it. Service workers are blocked, since they could fetch around the route,
 * and dialogs are dismissed as they appear, since one would block every
 * later action. A popup becomes the page the agent drives.
 */
export async function chromeBrowser(
  start: string,
  options: ChromeOptions = {},
): Promise<Browser> {
  const found = findBrowser();
  if (!found) {
    throw new Error(
      "No browser found: install Google Chrome, or run `pnpm exec playwright-core install chromium`.",
    );
  }
  const allowed = bounds(start, options);
  const home = options.trusted ? new URL(start).origin : undefined;
  const blocked = new Set<string>();

  const browser: PlaywrightBrowser = await chromium.launch({
    ...found,
    headless: true,
  });
  let page: Page;
  try {
    const context: BrowserContext = await browser.newContext({
      viewport: VIEWPORT,
      serviceWorkers: "block",
    });
    const block = (url: string) => {
      blocked.add(url);
      options.onBlocked?.(url);
    };
    await context.route("**/*", async (route) => {
      const request = route.request();
      const url = request.url();
      if (!(await allowed(url))) {
        block(url);
        return route.abort("blockedbyclient");
      }
      const target = new URL(url);
      const outside =
        (target.protocol === "http:" || target.protocol === "https:") &&
        target.origin !== home;
      // A trusted start keeps Chromium's own network; everything else goes
      // through the guarded fetch.
      if (!outside) return route.continue();
      try {
        const response = await proxyRequest(
          {
            url,
            method: request.method(),
            headers: await request.allHeaders(),
            body: request.postDataBuffer(),
          },
          options.fetch,
        );
        return route.fulfill(response);
      } catch {
        block(url);
        return route.abort("blockedbyclient");
      }
    });
    // Sockets don't pass through the route above, so an untrusted start's
    // pages get none.
    if (!options.trusted) {
      await context.routeWebSocket(/.*/, (socket) => void socket.close());
    }
    const watch = (p: Page) => {
      p.on("dialog", (dialog) => void dialog.dismiss().catch(() => {}));
    };
    context.on("page", (opened) => {
      watch(opened);
      page = opened;
    });
    page = await context.newPage();
  } catch (error) {
    await browser.close();
    throw error;
  }

  const goto = async (address: string) => {
    // file: loads don't always pass through the route, so check here too.
    if (!(await allowed(address))) {
      blocked.add(address);
      options.onBlocked?.(address);
      throw new Error(`blocked: ${address} is outside the allowed sites.`);
    }
    try {
      await page.goto(address, { waitUntil: "load", timeout: 20_000 });
    } catch (error) {
      if (blocked.has(address) || blocked.has(new URL(address).toString())) {
        throw new Error(`blocked: ${address} is outside the allowed sites.`);
      }
      const reason = error instanceof Error ? error.message.split("\n")[0] : "";
      throw new Error(`page did not load: ${address} (${reason})`);
    }
  };

  return {
    goto,
    screenshot: () => page.screenshot({ type: "png" }),
    click: (x, y) => page.mouse.click(x, y),
    type: (text) => page.keyboard.type(text),
    press: (key) => page.keyboard.press(key),
    scroll: (dx, dy) => page.mouse.wheel(dx, dy),
    wait: (ms) => page.waitForTimeout(ms),
    url: () => page.url(),
    close: () => browser.close(),
  };
}
