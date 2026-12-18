// pnpm extract:eval: classifies and extracts the 18 labeled documents in
// content/eval/documents and prints a Markdown row per document, then the
// kinds right and the fields right. Chrome renders each document: an invoice
// as a PDF, everything else as a screenshot (a .txt email is shown in a
// <pre>), so the eval exercises the PDF and image paths with no binary files
// in the repository. 2 Haiku calls per document on the API key, so it is
// paid; it runs the documents one after another.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

const MODEL = "claude-haiku-5-5";
const DIR = join(process.cwd(), "content/eval/documents");
const USAGE = "Usage: pnpm extract:eval [--help]";
const HELP = `${USAGE}

Classifies and extracts the 18 labeled documents, then prints a row per
document and the scores. It is paid: 2 Haiku calls per document on the API
key, 36 calls in all. It takes no other options.`;

const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// A function, not top-level await: tsx compiles this file to CommonJS.
async function main() {
  // Flags are read before anything else. An unknown flag or an extra
  // positional is a usage error, so it exits before any browser or model.
  let help: boolean;
  try {
    const { values } = parseArgs({
      args: process.argv.slice(2),
      allowPositionals: false,
      options: { help: { type: "boolean" } },
    });
    help = values.help ?? false;
  } catch (error) {
    throw new Error(
      `${error instanceof Error ? error.message : error}\n${USAGE}`,
    );
  }
  if (help) {
    console.log(HELP);
    return;
  }

  // Loaded here, not at the top: these modules need the API key at load time,
  // and --help and usage errors must not need it.
  const { chromium } = await import("playwright-core");
  const { findBrowser } = await import("@/lib/browser-agent");
  const { chatModel } = await import("@/lib/chat");
  const { Expected, evaluate, HEADER, row, summary } =
    await import("@/lib/extract-eval");
  const { costOf } = await import("@/lib/providers");

  const browserOptions = findBrowser();
  if (!browserOptions) {
    throw new Error(
      "No Chrome or Chromium found. Install Google Chrome, or run pnpm exec playwright-core install chromium.",
    );
  }
  const expected = Expected.parse(
    JSON.parse(await readFile(join(DIR, "expected.json"), "utf8")),
  );
  const model = chatModel(MODEL);
  const browser = await chromium.launch({ ...browserOptions, headless: true });
  const rows = [];
  try {
    const page = await browser.newPage({
      viewport: { width: 820, height: 600 },
    });
    console.log(HEADER);
    for (const [file, labels] of Object.entries(expected)) {
      const raw = await readFile(join(DIR, file), "utf8");
      const html = file.endsWith(".txt")
        ? `<pre style="font:15px/1.5 Menlo,monospace;white-space:pre-wrap;margin:32px">${escape(raw)}</pre>`
        : raw;
      await page.setContent(html, { waitUntil: "load" });
      const source =
        labels.kind === "invoice"
          ? {
              kind: "file" as const,
              data: new Uint8Array(await page.pdf({ format: "A4" })),
              mediaType: "application/pdf" as const,
            }
          : {
              kind: "file" as const,
              data: new Uint8Array(await page.screenshot({ fullPage: true })),
              mediaType: "image/png" as const,
            };
      const result = await evaluate(file, source, labels, model);
      rows.push(result);
      console.log(row(result));
    }
  } finally {
    await browser.close();
  }

  console.log(`\n${summary(rows)}`);
  const misses = rows.filter((r) => r.wrong.length);
  if (misses.length) {
    console.log("\nWhat was read for each wrong field:");
    for (const miss of misses) {
      for (const [field, value] of Object.entries(miss.got)) {
        console.log(
          `- ${miss.file} ${field}: ${JSON.stringify(value)} (expected ${JSON.stringify(expected[miss.file].fields[field])})`,
        );
      }
    }
  }
  const usage = rows.reduce(
    (sum, r) => ({
      inputTokens: sum.inputTokens + r.usage.inputTokens,
      outputTokens: sum.outputTokens + r.usage.outputTokens,
    }),
    { inputTokens: 0, outputTokens: 0 },
  );
  const cost = costOf(MODEL, usage);
  console.error(
    `\n${rows.length * 2} calls on ${MODEL}: ${usage.inputTokens} in, ${usage.outputTokens} out, ${cost === undefined ? "price unknown" : `$${cost.toFixed(4)}`}.`,
  );
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
