// pnpm scrape <url> [--pages n] [--limit n]: reads a page, and the pages its
// next links lead to, and prints every supplier record the model finds, as
// JSON. It runs Haiku on the API key, so each page is a paid call.

import { parseArgs } from "node:util";

import { modelFor } from "@/lib/routing";
import { scrape, Supplier } from "@/lib/scrape";

const MODEL = modelFor("read").modelId;
const USAGE = "Usage: pnpm scrape <url> [--pages n] [--limit n]";
const HELP = `${USAGE}

  <url>        http:// or https:// address of the first page to read
  --pages n    how many pages to read, following next links (default 1)
  --limit n    stop after this many records (default: no limit)
  --help, -h   print this usage and exit`;

const checkUrl = (url: string) => {
  let protocol: string | undefined;
  try {
    protocol = new URL(url).protocol;
  } catch {
    // Not a URL at all; reported below like any other non-http address.
  }
  if (protocol !== "http:" && protocol !== "https:") {
    throw new Error(`The URL must start with http:// or https://.\n${USAGE}`);
  }
};

const count = (value: string | undefined, name: string) => {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) {
    throw new Error(`--${name} must be a whole number of 1 or more.`);
  }
  return n;
};

// A function, not top-level await: tsx compiles this file to CommonJS.
async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      pages: { type: "string" },
      limit: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    console.log(HELP);
    process.exit(0);
  }
  const [url] = positionals;
  if (!url || positionals.length > 1) throw new Error(USAGE);
  checkUrl(url);

  const result = await scrape(url, Supplier, modelFor("read"), {
    pages: count(values.pages, "pages"),
    limit: count(values.limit, "limit"),
  });

  console.log(JSON.stringify(result.items, null, 2));
  console.error(
    `\n${result.items.length} record${result.items.length === 1 ? "" : "s"} from ${result.pages.length} page${result.pages.length === 1 ? "" : "s"} (${result.pages.join(", ")}) on ${MODEL}: ${result.usage.inputTokens} in, ${result.usage.outputTokens} out, ${result.cost === undefined ? "price unknown" : `$${result.cost.toFixed(4)}`}.`,
  );
  process.exit(0);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
