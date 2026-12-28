/**
 * What a file is, read from its bytes. A file's name and its declared type
 * are the sender's claim, and both can be wrong, so nothing here takes them.
 */

import { unzipSync } from "fflate";

/** The files WorkBot reads, by media type, each with the name people know. */
const READABLE = {
  "application/pdf": "PDF",
  "image/png": "PNG",
  "image/jpeg": "JPEG",
  "image/webp": "WebP",
} as const;
export type MediaType = keyof typeof READABLE;
export const MEDIA_TYPES = Object.keys(READABLE) as MediaType[];

/** For a file input's accept: what its picker offers. */
export const ACCEPT = MEDIA_TYPES.join(",");

/** "PDF, PNG, JPEG, or WebP", for the message that refuses another file. */
export const READABLE_NAMES = new Intl.ListFormat("en", {
  type: "disjunction",
}).format(Object.values(READABLE));

/** Word and Excel are recognized, but nothing reads them yet. */
export type Format = MediaType | "docx" | "xlsx";

/**
 * The format a file's bytes show, or undefined for any other file. PDFs and
 * images open with a signature of their own. Word and Excel files are both
 * zips, told apart by the names of the parts inside.
 */
export function formatOf(bytes: Uint8Array): Format | undefined {
  const starts = (signature: string, at = 0) =>
    [...signature].every(
      (char, index) => bytes[at + index] === char.charCodeAt(0),
    );
  if (starts("%PDF-")) return "application/pdf";
  if (starts("\x89PNG\r\n\x1a\n")) return "image/png";
  if (starts("\xff\xd8\xff")) return "image/jpeg";
  if (starts("RIFF") && starts("WEBP", 8)) return "image/webp";
  if (starts("PK\x03\x04")) {
    const parts = partNames(bytes);
    if (parts.has("word/document.xml")) return "docx";
    if (parts.has("xl/workbook.xml")) return "xlsx";
  }
  return undefined;
}

/** The media type of a file WorkBot reads, or undefined to refuse it. */
export function readableType(bytes: Uint8Array): MediaType | undefined {
  const format = formatOf(bytes);
  return MEDIA_TYPES.find((type) => type === format);
}

/**
 * The names of a zip's parts, from the list at its end. The filter turns
 * every part down, so none is unpacked, however large it claims to be. The
 * list can't outgrow the file, which the callers cap at 10 MB. A broken
 * archive throws, and counts as a zip with no parts.
 */
function partNames(bytes: Uint8Array): Set<string> {
  const names = new Set<string>();
  try {
    unzipSync(bytes, {
      filter: ({ name }) => {
        names.add(name);
        return false;
      },
    });
  } catch {
    return new Set();
  }
  return names;
}
