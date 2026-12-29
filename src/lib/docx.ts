/**
 * A Word file's text with its tracked changes in place. A converter that
 * renders the page accepts or rejects the changes, and a reviewer needs both
 * sides, so this reads the XML itself. It reads word/document.xml only:
 * headers, footers, footnotes and comments are not in the text.
 */

import { unzipSync } from "fflate";
import { SAXParser } from "sax";

import type { Change } from "@/lib/document-model";

/** The most XML unpacked: a small zip can expand enormously. */
const MAX_XML_BYTES = 20 * 1024 * 1024;

/** WordprocessingML's namespaces: the one Word writes, and the strict one. */
const WORD_XML = [
  "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
  "http://purl.oclc.org/ooxml/wordprocessingml/main",
];

/** The elements that hold a tracked change. A move is one of each. */
const CHANGES: Record<string, Change["type"]> = {
  ins: "inserted",
  moveTo: "inserted",
  del: "deleted",
  moveFrom: "deleted",
};

/** A stretch of a paragraph: plain, or a change. */
type Stretch = { type: Change["type"] | null; text: string };

/**
 * The document's text in one pass: a line per paragraph, a bar between table
 * cells, [+inserted+] and [-deleted-] where they stand. The same marks typed
 * in the text itself get a backslash, so only a tracked change reads as one.
 * Throws for a file that is broken or unpacks to over 20 MB.
 */
export function docxText(bytes: Uint8Array): string {
  const parser = new SAXParser(true, { xmlns: true, strictEntities: true });
  parser.onerror = (error) => {
    throw error;
  };

  /** Where finished lines go: the document, or the table cell being read. */
  const lines: string[][] = [[]];
  const rows: string[][] = [];
  const paragraphs: Stretch[][] = [];
  /** The paragraphs whose mark, the end of the line, is a change. */
  const marks = new Map<Stretch[], Change["type"]>();
  /** The changes the parser is inside, and the elements, outermost first. */
  const changes: Change["type"][] = [];
  const open: string[] = [];
  let skipped = 0;

  const add = (type: Stretch["type"], text: string) => {
    const paragraph = paragraphs.at(-1);
    if (!paragraph || !text || skipped) return;
    const last = paragraph.at(-1);
    // One change is often split over runs, even in the middle of a word.
    if (last?.type === type) last.text += text;
    else paragraph.push({ type, text });
  };
  // Text someone inserted and someone deleted again is gone.
  const current = () =>
    changes.includes("deleted") ? "deleted" : (changes[0] ?? null);

  parser.onopentag = ({ local, uri }) => {
    // The same drawing again, for a Word too old to read the first one.
    if (local === "Fallback") skipped++;
    const name = WORD_XML.includes(uri) ? local : "";
    if (name === "p") paragraphs.push([]);
    if (name === "tr") rows.push([]);
    if (name === "tc") lines.push([]);
    // In a paragraph's properties, a tab is a tab stop.
    if (name === "tab" && open.at(-1) === "r") add(current(), "\t");
    if (name === "br" || name === "cr") add(current(), "\n");
    if (name === "noBreakHyphen") add(current(), "-");
    if (CHANGES[name]) {
      // Inside a paragraph's own properties, the change is to its mark: the
      // paragraph was split from the next one, or joined to it.
      if (open.at(-1) === "rPr" && open.at(-2) === "pPr") {
        marks.set(paragraphs.at(-1)!, CHANGES[name]);
      }
      changes.push(CHANGES[name]);
    }
    open.push(name);
  };
  parser.ontext = (text) => {
    const name = open.at(-1);
    if (name === "t" || name === "delText") add(current(), text);
  };

  parser.onclosetag = (closed) => {
    if (closed.split(":").at(-1) === "Fallback") skipped--;
    const name = open.pop()!;
    if (CHANGES[name]) changes.pop();
    if (name === "p") {
      const paragraph = paragraphs.pop()!;
      const mark = marks.get(paragraph);
      // Beside a change of the same kind, the mark says nothing more.
      if (mark && paragraph.at(-1)?.type !== mark) {
        paragraph.push({ type: mark, text: "¶" });
      }
      lines.at(-1)!.push(paragraph.map(written).join(""));
    }
    if (name === "tc") rows.at(-1)?.push(lines.pop()!.join(" "));
    if (name === "tr") lines.at(-1)!.push(rows.pop()!.join(" | "));
  };

  parser.write(documentXml(bytes)).close();
  return lines[0].join("\n");
}

const written = ({ type, text }: Stretch): string => {
  // A backslash inside each mark the text itself holds: [\+ and +\].
  const plain = text
    .replace(/\[([+-])/g, "[\\$1")
    .replace(/([+-])\]/g, "$1\\]");
  if (type === "inserted") return `[+${plain}+]`;
  return type === "deleted" ? `[-${plain}-]` : plain;
};

/** Every change in docxText's text, in order, as it was typed. */
export function changesIn(text: string): Change[] {
  const marked = /\[\+([\s\S]+?)\+\]|\[-([\s\S]+?)-\]/g;
  return [...text.matchAll(marked)].map(([, inserted, deleted]) => ({
    type: inserted === undefined ? "deleted" : "inserted",
    text: (inserted ?? deleted)
      .replace(/\[\\([+-])/g, "[$1")
      .replace(/([+-])\\\]/g, "$1]"),
  }));
}

function documentXml(bytes: Uint8Array): string {
  let found = false;
  const parts = unzipSync(bytes, {
    filter: ({ name, originalSize }) => {
      // Once: a zip can list the same part again and again.
      if (found || name !== "word/document.xml") return false;
      if (originalSize > MAX_XML_BYTES) {
        throw new Error("The document unpacks to over 20 MB.");
      }
      return (found = true);
    },
  });
  // Fails on bytes that aren't UTF-8, rather than reading them wrong.
  return new TextDecoder("utf-8", { fatal: true }).decode(
    parts["word/document.xml"],
  );
}
