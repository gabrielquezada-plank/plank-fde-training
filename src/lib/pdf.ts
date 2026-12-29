/** A PDF's text layer: the words in the file, without how the page looks. */

import { extractText, getDocumentProxy } from "unpdf";

/** A PDF is untrusted, so a longer one isn't read here. */
const MAX_PAGES = 100;
/** Letters and digits a page. A scan has none, or a stray stamp's. */
const MIN_CHARACTERS = 50;

/**
 * The text of each page, in order. Throws for a PDF pdf.js can't open, such
 * as an encrypted or broken one, and for one over the page limit.
 */
export async function pdfPages(bytes: Uint8Array): Promise<string[]> {
  // pdf.js takes over the buffer it is given, so it gets a copy.
  const pdf = await getDocumentProxy(bytes.slice());
  try {
    if (pdf.numPages > MAX_PAGES) {
      throw new Error(`The PDF has over ${MAX_PAGES} pages.`);
    }
    return (await extractText(pdf)).text;
  } finally {
    await pdf.loadingTask.destroy();
  }
}

/**
 * Whether the pages are pictures of text: under 50 letters and digits each,
 * on average. It is a heuristic. A sparse typed page can fall under it and
 * goes as the file, which costs more and loses nothing. Scans that carry a
 * little text, such as a stamp, can hide behind the average of typed pages.
 */
export function scanned(pages: string[]): boolean {
  const characters = pages.join("").match(/[\p{L}\p{N}]/gu)?.length ?? 0;
  return characters < MIN_CHARACTERS * pages.length || pages.length === 0;
}
