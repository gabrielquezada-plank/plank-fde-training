import { lookup as dnsLookup } from "node:dns/promises";
import { isIP, type LookupFunction } from "node:net";

import { Agent, fetch as undiciFetch } from "undici";

/** At most this many bytes of a body are read. */
export const MAX_BYTES = 512 * 1024;
/** The extracted text of a page is cut to this many characters. */
export const MAX_CHARS = 8_000;
const MAX_REDIRECTS = 5;

/**
 * Who WorkBot says it is when it fetches a page, as a polite crawler does.
 * Generic on purpose: no person's name or address.
 */
export const USER_AGENT = "WorkBot/1.0 (course project)";

export type WebOptions = {
  fetch?: typeof globalThis.fetch;
  /** Resolves a host name to its addresses; tests pass a fake. */
  lookup?: (hostname: string) => Promise<string[]>;
};

export type Page = { url: string; title: string; text: string };

/** A page's raw HTML and the address it was finally read from. */
export type FetchedPage = { url: string; html: string };

/**
 * Fetches a public web page and returns its HTML. It refuses anything but
 * http and https, localhost and .internal names, and every host that resolves
 * to a private, shared (100.64.0.0/10) or link-local (169.254.0.0/16, where
 * cloud metadata services answer) address. It follows redirects by hand, so
 * each hop is checked the same way, and reads at most 512 KB of the body.
 *
 * The real fetch checks the addresses again when it connects, so a name that
 * resolves to a public address during the check and a private one at connect
 * time (DNS rebinding) is refused too.
 */
export async function fetchPage(
  address: string,
  options: WebOptions = {},
): Promise<FetchedPage> {
  const fetch = options.fetch ?? guardedFetch;
  const lookup = options.lookup ?? defaultLookup;

  let url = new URL(address);
  for (let hop = 0; ; hop++) {
    await assertPublic(url, lookup);
    const response = await fetch(url, {
      redirect: "manual",
      headers: {
        accept: "text/html, text/plain;q=0.9, */*;q=0.1",
        "user-agent": USER_AGENT,
      },
    });
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location) {
      if (hop >= MAX_REDIRECTS) throw new Error("Too many redirects.");
      url = new URL(location, url);
      continue;
    }
    if (!response.ok) {
      throw new Error(`${url} answered ${response.status}.`);
    }
    const html = await readCapped(response, MAX_BYTES);
    return { url: url.toString(), html };
  }
}

/**
 * Fetches a public web page with fetchPage's guards and returns its text, cut
 * to chars (MAX_CHARS by default).
 */
export async function readPage(
  address: string,
  { chars = MAX_CHARS, ...options }: WebOptions & { chars?: number } = {},
): Promise<Page> {
  const { url, html } = await fetchPage(address, options);
  return { url, ...extractText(html, chars) };
}

export type SearchResult = { title: string; url: string; snippet: string };

/** Searches the web with Brave Search's API. */
export async function searchWeb(
  query: string,
  options: { key: string; fetch?: typeof globalThis.fetch; count?: number },
): Promise<SearchResult[]> {
  const fetch = options.fetch ?? globalThis.fetch;
  const url = new URL("https://api.search.brave.com/res/v1/web/search");
  url.searchParams.set("q", query);
  url.searchParams.set("count", String(options.count ?? 5));
  const response = await fetch(url, {
    headers: {
      accept: "application/json",
      "x-subscription-token": options.key,
    },
  });
  if (!response.ok) {
    throw new Error(`Brave Search answered ${response.status}.`);
  }
  const body = (await response.json()) as {
    web?: { results?: { title: string; url: string; description?: string }[] };
  };
  return (body.web?.results ?? []).map((result) => ({
    title: result.title,
    url: result.url,
    snippet: stripTags(result.description ?? ""),
  }));
}

/**
 * A DNS lookup for net.connect that refuses private addresses, so the check
 * holds for the address the socket actually connects to.
 */
export function guardedLookup(
  resolve: (hostname: string) => Promise<{ address: string; family: number }[]>,
): LookupFunction {
  return (hostname, options, callback) => {
    resolve(hostname).then(
      (records) => {
        const blocked = records.find((r) => isPrivateAddress(r.address));
        if (blocked || records.length === 0) {
          const error = new Error(
            blocked
              ? `Refusing ${hostname}: it resolves to ${blocked.address}.`
              : `${hostname} has no addresses.`,
          ) as NodeJS.ErrnoException;
          error.code = "ENOTFOUND";
          return callback(error, "", 0);
        }
        if (options.all) {
          (callback as (e: null, a: typeof records) => void)(null, records);
        } else {
          callback(null, records[0].address, records[0].family);
        }
      },
      (error) => callback(error, "", 0),
    );
  };
}

const agent = new Agent({
  connect: {
    lookup: guardedLookup((hostname) => dnsLookup(hostname, { all: true })),
  },
});

/**
 * fetch over a connection that checks every address it connects to, so a
 * name that turns private after an earlier check (DNS rebinding) is refused.
 */
export const guardedFetch: typeof globalThis.fetch = (input, init) =>
  undiciFetch(input as string | URL, {
    ...(init as object),
    dispatcher: agent,
  }) as unknown as Promise<Response>;

export async function defaultLookup(hostname: string): Promise<string[]> {
  const records = await dnsLookup(hostname, { all: true });
  return records.map((record) => record.address);
}

/**
 * Throws unless url is http or https on a host that resolves only to public
 * addresses: the rule readPage applies to every hop.
 */
export async function assertPublic(
  url: URL,
  lookup: (hostname: string) => Promise<string[]>,
) {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`Refusing ${url.protocol} URLs: only http and https.`);
  }
  // URL keeps IPv6 literals in brackets.
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".internal")
  ) {
    throw new Error(`Refusing ${host}: it is not a public host.`);
  }
  const addresses = isIP(host) ? [host] : await lookup(host);
  for (const address of addresses) {
    if (isPrivateAddress(address)) {
      throw new Error(`Refusing ${host}: it resolves to ${address}.`);
    }
  }
}

/** Private, loopback, shared, link-local and unspecified addresses. */
export function isPrivateAddress(address: string): boolean {
  if (isIP(address) === 4) return isPrivateIPv4(address);
  const ip = address.toLowerCase();
  // An IPv4 address carried in IPv6 (::ffff:10.0.0.1).
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIPv4(mapped[1]);
  return (
    ip === "::" ||
    ip === "::1" ||
    /^f[cd]/.test(ip) || // fc00::/7, unique local
    /^fe[89ab]/.test(ip) || // fe80::/10, link-local
    ip.startsWith("::ffff:") // other mapped forms
  );
}

function isPrivateIPv4(address: string): boolean {
  const [a, b] = address.split(".").map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // 100.64.0.0/10, shared
    (a === 169 && b === 254) || // 169.254.0.0/16, link-local
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224 // multicast and reserved
  );
}

async function readCapped(response: Response, maxBytes: number) {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    const room = maxBytes - size;
    chunks.push(value.length > room ? value.subarray(0, room) : value);
    size += Math.min(value.length, room);
  }
  await reader.cancel().catch(() => {});
  return new TextDecoder().decode(Buffer.concat(chunks));
}

const BLOCK_TAGS =
  /<\/?(p|div|br|li|ul|ol|h[1-6]|tr|table|section|article|header|footer|blockquote|pre|hr)\b[^>]*>/gi;

/**
 * Drops scripts, styles and tags but keeps block boundaries as line breaks,
 * and cuts the result to maxChars, 8,000 by default.
 */
export function extractText(
  html: string,
  maxChars = MAX_CHARS,
): { title: string; text: string } {
  const title = decodeEntities(
    html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "",
  ).trim();
  const text = decodeEntities(
    html
      .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, "")
      .replace(/<head\b[\s\S]*?<\/head\s*>/gi, "")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(BLOCK_TAGS, "\n")
      .replace(/<[^>]+>/g, ""),
  )
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
  return { title, text: text.slice(0, maxChars) };
}

function stripTags(html: string) {
  return decodeEntities(html.replace(/<[^>]+>/g, "")).trim();
}

function decodeEntities(text: string) {
  return text
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(?:(\d+)|[xX]([0-9a-fA-F]+));/g, (whole, dec, hex) => {
      const code = dec !== undefined ? parseInt(dec, 10) : parseInt(hex, 16);
      // Past U+10FFFF there is no character: keep the entity as typed
      // instead of letting String.fromCodePoint throw a RangeError.
      return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    })
    .replace(/&amp;/g, "&");
}
