import { generateText, Output, type LanguageModel } from "ai";
import { z } from "zod";

import { costOf } from "@/lib/providers";
import { extractText, fetchPage, type WebOptions } from "@/lib/tools/web";

/**
 * A scraper that asks for what it wants instead of where it sits. Each page
 * is fetched with readPage's guards, reduced to text, and the model returns
 * every record that fits a Zod schema, which Zod then checks. No selectors,
 * so a new layout doesn't break it.
 */

/** The page text the model reads, in characters. */
export const PAGE_CHARS = 12_000;

/** Link texts a page uses for its next page, compared without case. */
const NEXT_TEXTS = new Set(["next", "more", "older", "›", "»"]);

const decode = (text: string) =>
  text
    .replace(/&nbsp;/g, " ")
    .replace(/&raquo;/g, "»")
    .replace(/&rsaquo;/g, "›")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) =>
      String.fromCodePoint(parseInt(code, 16)),
    )
    .replace(/&amp;/g, "&");

const attribute = (tag: string, name: string) =>
  new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i")
    .exec(tag)
    ?.slice(1)
    .find((v) => v !== undefined);

/** An anchor's text, decoded; "" when it holds an entity that isn't a code point. */
const linkText = (inner: string) => {
  try {
    return decode(inner.replace(/<[^>]+>/g, ""))
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  } catch {
    return "";
  }
};

const hasRelNext = (tag: string) =>
  (attribute(tag, "rel") ?? "").toLowerCase().split(/\s+/).includes("next");

/**
 * The address of the page this page calls next, resolved against base: a
 * link or anchor with rel="next", or an anchor whose text is next, more,
 * older, › or ». rel="next" wins over link text. Undefined when there is
 * none, or when its address isn't http or https.
 */
export function nextLink(html: string, base: string): string | undefined {
  const candidates: string[] = [];
  const byText: string[] = [];

  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const href = attribute(tag, "href");
    if (href && hasRelNext(tag)) candidates.push(href);
  }
  for (const [, tag, inner] of html.matchAll(
    /(<a\b[^>]*>)([\s\S]*?)<\/a\s*>/gi,
  )) {
    const href = attribute(tag, "href");
    if (!href) continue;
    if (hasRelNext(tag)) candidates.push(href);
    const text = linkText(inner);
    if (NEXT_TEXTS.has(text) || NEXT_TEXTS.has(text.replace(/[\s›»]+$/, "")))
      byText.push(href);
  }

  for (const href of [...candidates, ...byText]) {
    try {
      const url = new URL(decode(href), base);
      if (url.protocol === "http:" || url.protocol === "https:") {
        url.hash = "";
        return url.toString();
      }
    } catch {
      // An unparseable href isn't a next link; try the next candidate.
    }
  }
  return undefined;
}

export const SCRAPE_PROMPT = `You extract records from a web page's text. The page's address is on the first line.

Return every record on the page that fits the schema, in the order the page lists them, and nothing that doesn't. Copy each value exactly as the page writes it: don't reformat, translate, convert or complete it. Use null for anything the page doesn't state. If the page has no matching records, return an empty list.`;

export type ScrapeOptions<T = unknown> = WebOptions & {
  /** How many pages to read, following next links. 1 by default. */
  pages?: number;
  /** The most records to return. */
  limit?: number;
  /** The page text the model reads, in characters. */
  chars?: number;
  /**
   * Milliseconds to wait before each page after the first, so a site isn't
   * hit in a burst. 1 second by default; use a site's Crawl-delay if longer.
   */
  delay?: number;
  /** The most tokens the model may answer with, per page. */
  maxOutputTokens?: number;
  /**
   * Records already read, by page address. A page found here isn't fetched
   * or sent to the model again, and every page read is added to it, so
   * callers that read the same pages more than once pay once.
   */
  cache?: Map<string, CachedPage<T>>;
};

/** A page's records and the next link it had, as the cache keeps them. */
export type CachedPage<T> = { items: T[]; next?: string };

/** Waits between pages; 1 second unless the caller says otherwise. */
export const PAGE_DELAY = 1_000;
const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

const ELEMENT = (tag: string) =>
  new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}\\s*>`, "gi");

/**
 * The part of a page that holds its records, to send the model less: the
 * <main> element when the page has one, or its only <article>, without the
 * <nav>, <header>, <footer> and <aside> around them. A general rule, not a
 * selector per site; when the rule would leave no text, the whole page.
 */
export function recordsHtml(html: string): string {
  const main = [...html.matchAll(ELEMENT("main"))];
  const articles = [...html.matchAll(ELEMENT("article"))];
  const part =
    main.length === 1
      ? main[0][1]
      : articles.length === 1
        ? articles[0][1]
        : html;
  const trimmed = ["nav", "header", "footer", "aside"].reduce(
    (rest, tag) => rest.replace(ELEMENT(tag), ""),
    part,
  );
  const hasText = (s: string) => /\S/.test(s.replace(/<[^>]*>/g, ""));
  return hasText(trimmed) ? trimmed : html;
}

export type ScrapeResult<T> = {
  items: T[];
  /** The addresses read, in order. */
  pages: string[];
  usage: { inputTokens: number; outputTokens: number };
  /** Dollars, from the model's price; undefined for a model without one. */
  cost: number | undefined;
};

/**
 * Reads up to `pages` pages from url, following each page's next link, and
 * returns the records the model finds that fit Item, validated by Zod. A page
 * without records adds nothing; a page that isn't there throws fetchPage's
 * error, with its status.
 */
export async function scrape<Item extends z.ZodType>(
  url: string,
  Item: Item,
  model: LanguageModel,
  options: ScrapeOptions<z.infer<Item>> = {},
): Promise<ScrapeResult<z.infer<Item>>> {
  const {
    pages = 1,
    limit = Infinity,
    chars = PAGE_CHARS,
    delay = PAGE_DELAY,
    maxOutputTokens = 8_000,
    cache,
    ...web
  } = options;
  if (!(delay >= 0)) throw new Error("delay must be 0 or more.");
  for (const [name, value] of Object.entries({
    pages,
    limit,
    chars,
    maxOutputTokens,
  })) {
    if (value !== Infinity && (!Number.isInteger(value) || value < 1)) {
      throw new Error(`${name} must be a whole number of 1 or more.`);
    }
  }
  const schema = z.object({ items: z.array(Item) });
  const items: z.infer<Item>[] = [];
  const read: string[] = [];
  const usage = { inputTokens: 0, outputTokens: 0 };

  let next: string | undefined = url;
  let fetched = 0;
  while (next && read.length < pages && items.length < limit) {
    const cached: CachedPage<z.infer<Item>> | undefined = cache?.get(next);
    let found: z.infer<Item>[];
    let candidate: string | undefined;
    if (cached) {
      // Read before: no fetch, no wait and no model call.
      read.push(next);
      found = cached.items;
      candidate = cached.next;
    } else {
      if (fetched > 0 && delay > 0) await sleep(delay);
      const page = await fetchPage(next, web);
      fetched++;
      read.push(page.url);
      const { title } = extractText(page.html, chars);
      const { text } = extractText(recordsHtml(page.html), chars);
      const result = await generateText({
        model,
        system: SCRAPE_PROMPT,
        prompt: `${page.url}\n${title ? `Title: ${title}\n` : ""}\n${text}`,
        output: Output.object({ schema }),
        maxOutputTokens,
      });
      usage.inputTokens += result.usage.inputTokens ?? 0;
      usage.outputTokens += result.usage.outputTokens ?? 0;
      // Output.object validated it already; parsing again keeps the
      // guarantee in this file, whatever the SDK does.
      found = schema.parse(result.output).items;
      candidate = nextLink(page.html, page.url);
      const entry = { items: found, next: candidate };
      cache?.set(next, entry);
      if (page.url !== next) cache?.set(page.url, entry);
    }
    items.push(...found);

    // Stop at a next link that leads back to a page already read.
    next = candidate && !read.includes(candidate) ? candidate : undefined;
  }

  const modelId = typeof model === "string" ? model : model.modelId;
  return {
    items: items.slice(0, limit),
    pages: read,
    usage,
    cost: costOf(modelId, usage),
  };
}

const asWritten = (what: string) =>
  z
    .string()
    .nullable()
    .describe(
      `${what}, copied exactly as the page writes it; null if not stated`,
    );

/** A supplier, as a supplier's page or a listing of suppliers states it. */
export const Supplier = z.object({
  name: asWritten("The supplier's or business's name"),
  hours: asWritten(
    "Every opening-hours line the page states for this supplier (store, office, notary and so on), each with its days and times as written, such as 'Mon–Fri 8am–5pm'; several joined with '; '. Not pickup, delivery or cut-off times",
  ),
  services: z
    .array(z.string())
    .nullable()
    .describe(
      "The services or products the supplier offers, each as the page names it; null if none are listed",
    ),
  prices: z
    .array(z.string())
    .nullable()
    .describe(
      "Prices or rates the page states, each with its item and currency as written, such as 'Delivery: $45'; null if none",
    ),
  contact: asWritten(
    "Every way to reach this supplier that the page states, all of them, as written: the street address, each phone and fax number, and the email; joined with ' · '",
  ),
});
export type Supplier = z.infer<typeof Supplier>;
