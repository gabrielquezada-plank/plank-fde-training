import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  chromium,
  type BrowserContext,
  type Page,
  type Browser as PlaywrightBrowser,
} from "playwright-core";

import { assertPublic, defaultLookup } from "@/lib/tools/web";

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
 * The rule for every request the browser makes. Allowed: the start site
 * (same scheme, host and port as start, even an internal portal); when start
 * is a file, exactly that file; inline addresses (about:blank, data: and
 * blob:), which reach no network; and http or https addresses whose host
 * resolves only to public addresses, by readPage's rule. Everything else is
 * blocked: other files, localhost, private, loopback and link-local
 * addresses, and other schemes.
 */
export function bounds(
  start: string,
  lookup: (hostname: string) => Promise<string[]> = defaultLookup,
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
      return home.protocol === "file:" && samePath(url, home);
    }
    if (url.origin === home.origin && home.protocol !== "file:") return true;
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
 * `pnpm exec playwright install chromium` downloads. Undefined when neither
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

export type ChromeOptions = {
  lookup?: (hostname: string) => Promise<string[]>;
  /** Called with each request the bounds block. */
  onBlocked?: (url: string) => void;
};

/**
 * Starts a headless browser at start, 1024 by 768, inside bounds(start).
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
      "No browser found: install Google Chrome, or run `pnpm exec playwright install chromium`.",
    );
  }
  const allowed = bounds(start, options.lookup);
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
    await context.route("**/*", async (route) => {
      const url = route.request().url();
      if (await allowed(url)) return route.continue();
      blocked.add(url);
      options.onBlocked?.(url);
      return route.abort("blockedbyclient");
    });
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
