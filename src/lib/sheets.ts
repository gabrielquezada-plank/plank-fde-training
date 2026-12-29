import { io } from "next/cache";
import { z } from "zod";

import { query } from "@/lib/db";
import {
  type Cell,
  type Grid,
  readCells,
  SheetProblem,
  UNREAD,
} from "@/lib/xlsx";

/**
 * Spreadsheets, too large for a prompt: each is read into typed columns and
 * rows, for a database to query. Types come from every value in code, which
 * is exact for an export. A sheet typed by hand, with dates as text or units
 * in its headers, keeps those columns as text.
 */

/**
 * The largest file taken. Vercel refuses a request over 4.5 MB before it
 * reaches the app; 50,000 orders of 10 columns are about 3 MB.
 */
export const MAX_SHEET_MB = 4;

/** DuckDB's names for the types. */
export const COLUMN_TYPES = [
  "VARCHAR",
  "DOUBLE",
  "DATE",
  "TIMESTAMP",
  "BOOLEAN",
] as const;

const Column = z.object({
  /** The header made safe for SQL: a to z, digits and _. */
  name: z.string(),
  header: z.string(),
  type: z.enum(COLUMN_TYPES),
  /** Cells the file holds no value for: errors, and formulas with no result. */
  unread: z.number().int(),
});
export type Column = z.infer<typeof Column>;

const Total = z.object({
  column: z.string(),
  /** The figure in the totals row, or null when the file holds none. */
  stated: z.number().nullable(),
  sum: z.number(),
});
export type Total = z.infer<typeof Total>;

export type Value = Exclude<Cell, typeof UNREAD> | null;
export type Sheet = {
  columns: Column[];
  rows: Value[][];
  /** The totals row's figures beside each column's sum; null without the row. */
  totals: Total[] | null;
};

/** The header is looked for in this many rows from the top. */
const HEADER_ROWS = 20;

const isTotalLabel = (cell: Cell | undefined) =>
  typeof cell === "string" && /^(grand )?totals?:?$/i.test(cell);

/**
 * The first visible worksheet as a table. The header is the first of the top
 * rows whose cells are all distinct text, which passes over a merged title,
 * since every cell of a merged range reads the same. A last row labeled Total
 * is not data: left in, a sum would count everything twice.
 */
export function readSheet(bytes: Uint8Array): Sheet {
  const grid = readCells(bytes).filter((row) =>
    row?.some((cell) => cell !== undefined),
  );
  const at = headerAt(grid);
  if (at === -1) throw new SheetProblem("has no header row WorkBot can find");
  const header = grid[at];
  const body = grid.slice(at + 1);
  const totalRow = body.at(-1)?.some(isTotalLabel) ? body.pop() : undefined;
  if (body.length === 0) throw new SheetProblem("has no rows under its header");

  // A column with no header still counts when it holds something.
  let width = header.length;
  for (const row of body) width = Math.max(width, row.length);
  const kept = Array.from({ length: width }, (_, i) => i).filter(
    (i) => header[i] !== undefined || body.some((row) => row[i] !== undefined),
  );

  const names = new Set<string>();
  const columns = kept.map((i): Column => {
    const title = String(header[i] ?? "");
    return {
      name: sqlName(title, names),
      header: title,
      type: typeOf(body, i),
      unread: body.filter((row) => row[i] === UNREAD).length,
    };
  });
  const totals = totalRow
    ? kept.flatMap((i, index): Total[] => {
        const stated = totalRow[i];
        if (typeof stated !== "number" && stated !== UNREAD) return [];
        let sum = 0;
        for (const row of body) {
          const cell = row[i];
          if (typeof cell === "number") sum += cell;
        }
        return [
          {
            column: columns[index].name,
            stated: stated === UNREAD ? null : stated,
            sum,
          },
        ];
      })
    : null;
  const rows = body.map((row) =>
    kept.map((i): Value => {
      const cell = row[i];
      return cell === undefined || cell === UNREAD ? null : cell;
    }),
  );
  return { columns, rows, totals };
}

function headerAt(grid: Grid): number {
  let width = 0;
  for (const row of grid) width = Math.max(width, row.length);
  return grid.slice(0, HEADER_ROWS).findIndex((row) => {
    const cells = row.filter((cell) => cell !== undefined);
    return (
      // A title in one cell is distinct text too, so most must be filled.
      cells.length > width / 2 &&
      cells.every((cell) => typeof cell === "string") &&
      new Set(cells).size === cells.length
    );
  });
}

/** The one type every value of a column has, or VARCHAR. */
function typeOf(body: Grid, column: number): Column["type"] {
  const types = new Set<Column["type"]>();
  for (const row of body) {
    const cell = row[column];
    if (cell === undefined || cell === UNREAD) continue;
    if (cell instanceof Date) {
      types.add(cell.getTime() % 86_400_000 ? "TIMESTAMP" : "DATE");
    } else if (typeof cell === "number") types.add("DOUBLE");
    else if (typeof cell === "boolean") types.add("BOOLEAN");
    else return "VARCHAR";
  }
  // Days and times in one column: a day is its midnight.
  if (types.has("TIMESTAMP")) types.delete("DATE");
  const [type = "VARCHAR"] = types;
  return types.size > 1 ? "VARCHAR" : type;
}

/** "Unit price" → "unit_price", unlike every name taken so far. */
function sqlName(header: string, taken: Set<string>): string {
  const plain = header
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
  const base = /^\d/.test(plain) ? `c_${plain}` : plain || "column";
  let name = base;
  for (let n = 2; taken.has(name); n++) name = `${base}_${n}`;
  taken.add(name);
  return name;
}

/** Whether a stated total is its column's sum, give or take half a cent. */
export const reconciles = ({ stated, sum }: Total) =>
  stated !== null && Math.abs(stated - sum) < 0.005;

const StoredSheet = z.object({
  id: z.uuid(),
  name: z.string(),
  columns: z.array(Column),
  totals: z.array(Total).nullable(),
  rowCount: z.number().int(),
  createdAt: z.coerce.date(),
});
export type StoredSheet = z.infer<typeof StoredSheet>;

const COLUMNS = `id, name, columns, totals, row_count as "rowCount",
  created_at as "createdAt"`;

/** Keeps the file with what readSheet found in it, but not the rows. */
export async function saveSheet(
  name: string,
  bytes: Uint8Array,
  { columns, rows, totals }: Sheet,
): Promise<StoredSheet> {
  const saved = await query(
    `insert into sheets (name, bytes, columns, totals, row_count)
     values ($1, $2::bytea, $3::text::jsonb, $4::text::jsonb, $5)
     returning ${COLUMNS}`,
    [
      name,
      bytes,
      JSON.stringify(columns),
      totals && JSON.stringify(totals),
      rows.length,
    ],
  );
  return StoredSheet.parse(saved[0]);
}

/** A stored sheet, read again from its file: the table keeps no rows. */
export async function openSheet(id: string): Promise<Sheet | undefined> {
  if (!z.uuid().safeParse(id).success) return undefined;
  const [row] = await query<{ bytes: Uint8Array }>(
    "select bytes from sheets where id = $1",
    [id],
  );
  // postgres.js returns a Buffer and PGlite a Uint8Array: hand on plain bytes.
  return row && readSheet(new Uint8Array(row.bytes));
}

/** The latest 50 sheets, newest first. */
export async function listSheets(): Promise<StoredSheet[]> {
  await io();
  const rows = await query(
    `select ${COLUMNS} from sheets order by created_at desc, id limit 50`,
  );
  return rows.map((row) => StoredSheet.parse(row));
}
