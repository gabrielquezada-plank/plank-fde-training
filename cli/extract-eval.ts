// pnpm extract:eval: classifies and extracts the 18 labeled documents in
// content/eval/documents and prints a Markdown row per document, then the
// kinds right and the fields right. Chrome renders each document: an invoice
// as a PDF, everything else as a screenshot (a .txt email is shown in a
// <pre>), so the eval exercises the PDF and image paths with no binary files
// in the repository. 2 Haiku calls per document on the API key, so it is
// paid; it runs the documents one after another.

import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { chromium } from "playwright-core";

import { findBrowser } from "@/lib/browser-agent";
import { chatModel } from "@/lib/chat";
import { Expected, evaluate, HEADER, row, summary } from "@/lib/extract-eval";
import { costOf } from "@/lib/providers";

const MODEL = "claude-haiku-5-5";
const DIR = join(process.cwd(), "content/eval/documents");

const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// A function, not top-level await: tsx compiles this file to CommonJS.
async function main() {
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
