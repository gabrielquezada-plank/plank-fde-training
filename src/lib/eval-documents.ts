import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { chromium } from "playwright-core";

import { findBrowser } from "@/lib/browser-agent";
import type { Kind } from "@/lib/document-model";
import type { Source } from "@/lib/extract";
import { Expected, type Row } from "@/lib/extract-eval";

/** The labeled documents and expected.json, which says what each holds. */
export const DOCUMENTS_DIR = join(process.cwd(), "content/eval/documents");

const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Each page with the file a model reads. Chrome renders it: an invoice as a
 * PDF, everything else as a screenshot, so the evals exercise the PDF and
 * image paths with no binary files in the repository. The browser closes when
 * the loop ends, however it ends.
 */
export async function* rendered<T extends { kind: Kind; html: string }>(
  pages: T[],
): AsyncGenerator<{ page: T; source: Source }> {
  const options = findBrowser();
  if (!options) {
    throw new Error(
      "No Chrome or Chromium found. Install Google Chrome, or run pnpm exec playwright-core install chromium.",
    );
  }
  const browser = await chromium.launch({ ...options, headless: true });
  try {
    const tab = await browser.newPage({
      viewport: { width: 820, height: 600 },
    });
    for (const page of pages) {
      await tab.setContent(page.html, { waitUntil: "load" });
      const source: Source =
        page.kind === "invoice"
          ? {
              kind: "file",
              data: new Uint8Array(await tab.pdf({ format: "A4" })),
              mediaType: "application/pdf",
            }
          : {
              kind: "file",
              data: new Uint8Array(await tab.screenshot({ fullPage: true })),
              mediaType: "image/png",
            };
      yield { page, source };
    }
  } finally {
    await browser.close();
  }
}

/** Each labeled document, rendered, with its labels; a .txt email in a <pre>. */
export async function* documents(
  /** Only these files, when given. */
  only?: string[],
): AsyncGenerator<{
  file: string;
  labels: Expected[string];
  source: Source;
}> {
  const expected = Expected.parse(
    JSON.parse(await readFile(join(DOCUMENTS_DIR, "expected.json"), "utf8")),
  );
  const pages = await Promise.all(
    Object.entries(expected)
      .filter(([file]) => !only || only.includes(file))
      .map(async ([file, labels]) => {
        const raw = await readFile(join(DOCUMENTS_DIR, file), "utf8");
        const html = file.endsWith(".txt")
          ? `<pre style="font:15px/1.5 Menlo,monospace;white-space:pre-wrap;margin:32px">${escape(raw)}</pre>`
          : raw;
        return { file, labels, kind: labels.kind, html };
      }),
  );
  for await (const { page, source } of rendered(pages)) {
    yield { file: page.file, labels: page.labels, source };
  }
}

/**
 * A document's score: the share of its expected fields read right, or 0 when
 * it was classified as the wrong kind, since the wrong kind means the wrong
 * schema in the pipeline.
 */
export function documentScore(row: Row): number {
  if (row.classified !== row.expected || row.scored === 0) return 0;
  return row.right / row.scored;
}
