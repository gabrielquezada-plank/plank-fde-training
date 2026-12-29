/**
 * What a file is, read from its bytes. A file's name and its declared type
 * are the sender's claim, and both can be wrong, so nothing here takes them.
 */

import { unzipSync } from "fflate";

import { docxText } from "@/lib/docx";

/** A Word document is never cut, so a longer one is refused: about 70 pages. */
export const MAX_WORD_TEXT = 200_000;

/** A Word document's media type. */
export const WORD =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document" as const;

/** The files WorkBot takes, by media type, each with the name people know. */
const UPLOADS = {
  "application/pdf": "PDF",
  "image/png": "PNG",
  "image/jpeg": "JPEG",
  "image/webp": "WebP",
  [WORD]: "Word",
} as const;
export type UploadType = keyof typeof UPLOADS;
export const UPLOAD_TYPES = Object.keys(UPLOADS) as UploadType[];

/** What the model takes as a file. A Word document goes as its text. */
export type MediaType = Exclude<UploadType, typeof WORD>;

/** For a file input's accept: what its picker offers. */
export const ACCEPT = UPLOAD_TYPES.join(",");

const NAMES = new Intl.ListFormat("en", { type: "disjunction" }).format(
  Object.values(UPLOADS),
);

/** Excel is read as a sheet (src/lib/sheets.ts), not as a document. */
export type Format = UploadType | "xlsx";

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
    if (parts.has("word/document.xml")) return WORD;
    if (parts.has("xl/workbook.xml")) return "xlsx";
  }
  return undefined;
}

/**
 * The type of an uploaded file WorkBot can read, or what is wrong with it, to
 * follow the file's name: "isn't a PDF, PNG, JPEG, WebP, or Word file".
 */
export function checkUpload(
  bytes: Uint8Array,
): { mediaType: UploadType } | { problem: string } {
  const format = formatOf(bytes);
  const mediaType = UPLOAD_TYPES.find((type) => type === format);
  if (!mediaType) return { problem: `isn't a ${NAMES} file` };
  if (mediaType !== WORD) return { mediaType };
  let text: string;
  try {
    text = docxText(bytes);
  } catch {
    return { problem: "is a Word file WorkBot can't open" };
  }
  if (!/[\p{L}\p{N}]/u.test(text)) return { problem: "has no text to read" };
  if (text.length > MAX_WORD_TEXT) {
    return {
      problem: `has more text than WorkBot reads: ${MAX_WORD_TEXT.toLocaleString("en-US")} characters`,
    };
  }
  return { mediaType };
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
