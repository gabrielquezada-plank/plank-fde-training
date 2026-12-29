/**
 * The cells of an Excel file's first visible worksheet, read from its XML. The file is
 * untrusted: what it unpacks to, its rows and its columns are all capped, and
 * the parser loads nothing external.
 */

import { unzipSync } from "fflate";
import { SAXParser, type Tag } from "sax";

const MAX_XML_BYTES = 100 * 1024 * 1024;
export const MAX_ROWS = 200_000;
export const MAX_COLUMNS = 200;
/** Rows times columns: a small file can claim a huge, mostly empty table. */
const MAX_CELLS = 5_000_000;

/** What is wrong with a sheet, to follow the file's name: "has no header row". */
export class SheetProblem extends Error {}

/**
 * A cell whose value the file doesn't hold: an error such as #REF!, or a
 * formula saved with no result. It is not empty, and never 0.
 */
export const UNREAD = Symbol("unread");

/** A date is midnight UTC of its day, so no time zone can move it. */
export type Cell = string | number | boolean | Date | typeof UNREAD;

/** Rows by position; a row or a cell with nothing in it is undefined. */
export type Grid = (Cell | undefined)[][];

const DAY = 86_400_000;
/** From day 0 of Excel's 1900 calendar to 1970, in days; 1904 starts later. */
const EPOCH = 25_569;
const DAYS_1904 = 1_462;

export function readCells(bytes: Uint8Array): Grid {
  const text = unpack(bytes);

  // Which part is the first worksheet, and which calendar its dates count in.
  const worksheets = new Map<string, string>();
  parse(text("xl/_rels/workbook.xml.rels"), {
    open: (_, { Id, Type, Target }) => {
      if (Type?.endsWith("/worksheet")) worksheets.set(Id, Target);
    },
  });
  let target: string | undefined;
  let offset = -EPOCH;
  parse(text("xl/workbook.xml"), {
    open: (name, attributes) => {
      if (name === "workbookPr" && isTrue(attributes.date1904)) {
        offset += DAYS_1904;
      }
      if (name === "sheet" && (attributes.state ?? "visible") === "visible") {
        const id = Object.keys(attributes).find((key) => key.endsWith(":id"));
        target ??= id && worksheets.get(attributes[id]);
      }
    },
  });
  if (!target) throw new SheetProblem("has no worksheet");
  const sheet = target.startsWith("/") ? target.slice(1) : `xl/${target}`;

  const strings = sharedStrings(text("xl/sharedStrings.xml", true));
  const dateStyles = readDateStyles(text("xl/styles.xml", true));

  const grid: Grid = [];
  const merges: string[] = [];
  let row = -1;
  let column = -1;
  let type = "n";
  let style = 0;
  let formula = false;
  let value: string | undefined;
  parse(text(sheet), {
    open: (name, attributes) => {
      if (name === "row") {
        row = attributes.r ? Number(attributes.r) - 1 : row + 1;
        column = -1;
      } else if (name === "c") {
        column = attributes.r ? columnOf(attributes.r) : column + 1;
        type = attributes.t ?? "n";
        style = Number(attributes.s ?? 0);
        formula = false;
        value = undefined;
      } else if (name === "f") formula = true;
      else if (name === "v" || name === "is") value = "";
      else if (name === "mergeCell") merges.push(attributes.ref);
    },
    text: (part, name, inPhonetic) => {
      if (name === "v" || (name === "t" && !inPhonetic)) value += part;
    },
    close: (name) => {
      if (name !== "c") return;
      const cell = cellOf();
      if (cell === undefined) return;
      if (!(row >= 0 && row < MAX_ROWS)) {
        throw new SheetProblem(
          `has more than ${MAX_ROWS.toLocaleString("en-US")} rows`,
        );
      }
      if (!(column >= 0 && column < MAX_COLUMNS)) {
        throw new SheetProblem(`has more than ${MAX_COLUMNS} columns`);
      }
      (grid[row] ??= [])[column] = cell;
    },
  });

  function cellOf(): Cell | undefined {
    if (type === "e") return UNREAD;
    if (value === undefined) return formula ? UNREAD : undefined;
    if (type === "s") return strings[Number(value)]?.trim() || undefined;
    if (type === "b") return value === "1";
    if (type === "str" || type === "inlineStr")
      return value.trim() || undefined;
    if (type === "d") {
      // ISO 8601 without a zone, which Date would read as this machine's.
      const date = new Date(
        /T.*(Z|[+-]\d\d:\d\d)$/.test(value)
          ? value
          : value.includes("T")
            ? `${value}Z`
            : value,
      );
      return Number.isNaN(date.getTime()) ? value : date;
    }
    if (value === "") return undefined;
    const number = Number(value);
    if (!Number.isFinite(number)) return UNREAD;
    if (!dateStyles.has(style)) return number;
    return dateOf(number, offset);
  }

  let width = 0;
  for (const row of grid) width = Math.max(width, row?.length ?? 0);
  fillMerged(grid, width, merges);
  // filter passes over the rows that hold nothing.
  if (grid.filter(() => true).length * width > MAX_CELLS) {
    throw new SheetProblem(
      `has more than ${MAX_CELLS.toLocaleString("en-US")} cells`,
    );
  }
  return grid;
}

/** The date a serial number stands for; under 1, a time of day, as text. */
function dateOf(serial: number, offset: number): Cell {
  if (serial < 0) return serial;
  if (serial < 1) {
    return new Date(Math.round(serial * DAY)).toISOString().slice(11, 19);
  }
  // The 1900 calendar has a February 29 that never was, at 60.
  const days = offset === -EPOCH && serial < 60 ? serial + 1 : serial;
  const date = new Date(Math.round((days + offset) * DAY));
  return Number.isNaN(date.getTime()) ? serial : date;
}

/** Gives each cell of a merged range the value of its first one. */
function fillMerged(grid: Grid, width: number, merges: string[]) {
  // Real ranges never overlap, so together they can't cover more than this.
  let left = Math.min(grid.length * width, MAX_CELLS);
  for (const ref of merges) {
    const [from, to = from] = ref.split(":");
    const top = rowOf(from);
    const first = columnOf(from);
    const value = grid[top]?.[first];
    if (value === undefined) continue;
    const bottom = Math.min(rowOf(to), grid.length - 1);
    const last = Math.min(columnOf(to), width - 1);
    // A range that is backwards or malformed, which would add to what is left.
    if (!(bottom >= top && last >= first)) continue;
    left -= (bottom - top + 1) * (last - first + 1);
    if (left < 0) throw new Error("Merged ranges cover too much.");
    for (let row = top; row <= bottom; row++) {
      for (let column = first; column <= last; column++) {
        (grid[row] ??= [])[column] = value;
      }
    }
  }
}

/** "AB12" → 27. */
function columnOf(ref: string): number {
  let column = 0;
  for (let i = 0; i < ref.length; i++) {
    const code = ref.charCodeAt(i);
    if (code < 65) break;
    column = column * 26 + code - 64;
  }
  return column - 1;
}

/** "AB12" → 11. */
const rowOf = (ref: string) => Number(ref.replace(/^[A-Z]+/, "")) - 1;

const isTrue = (value: string | undefined) => value === "1" || value === "true";

function sharedStrings(xml: string): string[] {
  const strings: string[] = [];
  parse(xml, {
    open: (name) => {
      if (name === "si") strings.push("");
    },
    text: (part, name, inPhonetic) => {
      if (name === "t" && !inPhonetic) strings[strings.length - 1] += part;
    },
  });
  return strings;
}

/** The cell styles, by position, that show a number as a date or a time. */
function readDateStyles(xml: string): Set<number> {
  const formats = new Map<number, string>();
  const dates = new Set<number>();
  let inCells = false;
  let index = 0;
  parse(xml, {
    open: (name, attributes) => {
      if (name === "numFmt") {
        formats.set(Number(attributes.numFmtId), attributes.formatCode);
      }
      if (name === "cellXfs") inCells = true;
      if (name === "xf" && inCells) {
        const id = Number(attributes.numFmtId ?? 0);
        const format = formats.get(id);
        if (format === undefined ? isBuiltInDate(id) : isDateFormat(format)) {
          dates.add(index);
        }
        index++;
      }
    },
    close: (name) => {
      if (name === "cellXfs") inCells = false;
    },
  });
  return dates;
}

/** The formats a file uses by number alone. 46 is a duration, [h]:mm:ss. */
const isBuiltInDate = (id: number) =>
  (id >= 14 && id <= 22) ||
  (id >= 27 && id <= 36) ||
  id === 45 ||
  id === 47 ||
  (id >= 50 && id <= 58);

function isDateFormat(format: string): boolean {
  const [positive] = format.split(";");
  // A duration, such as [h]:mm, is an amount and stays a number.
  if (/\[(h+|m+|s+)\]/i.test(positive)) return false;
  // Left: the codes, without quoted text, escapes, colors and locales.
  return /[ymdhs]/i.test(
    positive.replace(/"[^"]*"|\\.|_.|\*.|\[[^\]]*\]|General/gi, ""),
  );
}

/** The parts WorkBot reads, as text; a missing one is "" when optional. */
function unpack(bytes: Uint8Array) {
  const seen = new Set<string>();
  let size = 0;
  const parts = unzipSync(bytes, {
    filter: ({ name, originalSize }) => {
      const read =
        /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[^/]+\.xml)$/.test(
          name,
        ) && !seen.has(name);
      if (!read) return false;
      seen.add(name);
      size += originalSize;
      if (size > MAX_XML_BYTES) {
        throw new SheetProblem("unpacks to over 100 MB");
      }
      return true;
    },
  });
  // Fails on bytes that aren't UTF-8, rather than reading them wrong.
  const decoder = new TextDecoder("utf-8", { fatal: true });
  return (name: string, optional = false) => {
    if (!parts[name]) {
      if (optional) return "";
      throw new Error(`The file has no ${name}.`);
    }
    return decoder.decode(parts[name]);
  };
}

type Handlers = {
  open?: (name: string, attributes: Record<string, string>) => void;
  /** A piece of text, the element it is in, and whether that is a reading aid. */
  text?: (part: string, name: string, inPhonetic: boolean) => void;
  close?: (name: string) => void;
};

/** Walks the XML, with each element's name without its namespace's prefix. */
function parse(xml: string, { open, text, close }: Handlers) {
  if (!xml) return;
  const parser = new SAXParser(true, { position: false, strictEntities: true });
  const local = (name: string) => name.slice(name.indexOf(":") + 1);
  const path: string[] = [];
  let phonetic = 0;
  parser.onerror = (error) => {
    throw error;
  };
  parser.onopentag = (tag: Tag) => {
    const name = local(tag.name);
    path.push(name);
    if (name === "rPh") phonetic++;
    open?.(name, tag.attributes);
  };
  if (text) {
    parser.ontext = parser.oncdata = (part) =>
      text(part, path[path.length - 1] ?? "", phonetic > 0);
  }
  parser.onclosetag = () => {
    const name = path.pop()!;
    if (name === "rPh") phonetic--;
    close?.(name);
  };
  parser.write(xml).close();
}
