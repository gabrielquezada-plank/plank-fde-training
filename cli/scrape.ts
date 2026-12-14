// pnpm scrape <url> [--pages n] [--limit n]: reads a page, and the pages its
// next links lead to, and prints every supplier record the model finds, as
// JSON. It runs Haiku on the API key, so each page is a paid call.

import { parseArgs } from "node:util";

import { chatModel } from "@/lib/chat";
import { scrape, Supplier } from "@/lib/scrape";

const MODEL = "claude-haiku-5-5";
const USAGE = "Usage: pnpm scrape <url> [--pages n] [--limit n]";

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
    },
  });
  const [url] = positionals;
  if (!url || positionals.length > 1) throw new Error(USAGE);

  const result = await scrape(url, Supplier, chatModel(MODEL), {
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
