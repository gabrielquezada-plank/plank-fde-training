import { describe, expect, it } from "vitest";

import { query } from "@/lib/db";
import { type Input, salesExport, xlsxFrom, xlsxOf } from "@/lib/fixtures/xlsx";
import {
  listSheets,
  readSheet,
  reconciles,
  saveSheet,
  type Sheet,
} from "@/lib/sheets";
import { MAX_ROWS } from "@/lib/xlsx";

const day = (iso: string) => new Date(iso);
const types = ({ columns }: Sheet) =>
  Object.fromEntries(columns.map(({ name, type }) => [name, type]));
/** A sheet of one column, under a header, beside a column of numbers. */
const column = (...values: Input[]) =>
  readSheet(xlsxFrom([["A", "N"], ...values.map((v, i) => [v, i])]));

describe("readSheet", () => {
  it("reads an export under its merged title, with typed columns and totals that reconcile", () => {
    const sheet = readSheet(salesExport(200));
    expect(types(sheet)).toEqual({
      order: "VARCHAR",
      date: "DATE",
      region: "VARCHAR",
      sales_rep: "VARCHAR",
      channel: "VARCHAR",
      product: "VARCHAR",
      units: "DOUBLE",
      unit_price: "DOUBLE",
      discount: "DOUBLE",
      total: "DOUBLE",
    });
    expect(sheet.rows).toHaveLength(200);
    expect(sheet.rows[0][0]).toBe("SO-100001");
    expect(sheet.rows.at(-1)?.[0]).toBe("SO-100200");
    expect(sheet.totals?.map(({ column }) => column)).toEqual([
      "units",
      "total",
    ]);
    expect(sheet.totals?.every(reconciles)).toBe(true);
  });

  it("types a column by all of its values, and a mixed one as text", () => {
    const sheet = readSheet(
      xlsxFrom([
        ["Day", "Moment", "Paid", "Amount", "Mixed", "Code", "Empty"],
        [
          day("2025-03-01"),
          day("2025-03-01T09:30:00Z"),
          true,
          1.5,
          1,
          "007",
          null,
        ],
        [day("2024-02-29"), day("2025-03-02"), false, -2, "n/a", "12", null],
      ]),
    );
    expect(types(sheet)).toEqual({
      day: "DATE",
      moment: "TIMESTAMP",
      paid: "BOOLEAN",
      amount: "DOUBLE",
      mixed: "VARCHAR",
      code: "VARCHAR",
      empty: "VARCHAR",
    });
    expect(sheet.rows[1]).toEqual([
      day("2024-02-29"),
      day("2025-03-02"),
      false,
      -2,
      "n/a",
      "12",
      null,
    ]);
  });

  it("keeps the day of a date in the 1904 calendar", () => {
    const sheet = readSheet(
      xlsxFrom(
        [
          ["Day", "N"],
          [day("2025-12-31"), 1],
        ],
        { date1904: true },
      ),
    );
    expect(sheet.rows[0][0]).toEqual(day("2025-12-31"));
  });

  it("reads a time of day as text, and a duration as a number", () => {
    const sheet = readSheet(
      xlsxOf(
        `<sheetData><row><c t="inlineStr"><is><t>At</t></is></c><c t="inlineStr"><is><t>Took</t></is></c></row><row><c s="2"><v>0.5</v></c><c s="3"><v>1.5</v></c></row></sheetData>`,
      ),
    );
    expect(sheet.rows).toEqual([["12:00:00", 1.5]]);
  });

  it("reads each cell of a merged range as its first", () => {
    const sheet = readSheet(
      xlsxFrom(
        [
          ["Region", "Units"],
          ["North", 1],
          [null, 2],
          ["South", 3],
        ],
        { merges: ["A2:A3"] },
      ),
    );
    expect(sheet.rows).toEqual([
      ["North", 1],
      ["North", 2],
      ["South", 3],
    ]);
  });

  it("reads a formula as its result, and counts one without a result, or an error, as unread", () => {
    const sheet = column(
      { formula: "1+1", result: 2 },
      { formula: "1+2" },
      { error: "#REF!" },
      null,
    );
    expect(sheet.columns[0]).toMatchObject({ type: "DOUBLE", unread: 2 });
    expect(sheet.rows.map(([cell]) => cell)).toEqual([2, null, null, null]);
  });

  it("says by how much a total is off, and when its formula has no result", () => {
    const { rows, totals } = readSheet(
      xlsxFrom([
        ["Item", "Units", "Price"],
        ["Shelf", 1, 0.1],
        ["Board", 2, 0.2],
        ["Grand total:", 5, { formula: "SUM(C2:C3)" }],
      ]),
    );
    expect(rows).toHaveLength(2);
    expect(totals).toEqual([
      { column: "units", stated: 5, sum: 3 },
      { column: "price", stated: null, sum: 0.1 + 0.2 },
    ]);
    expect(totals?.some(reconciles)).toBe(false);
    // 0.1 + 0.2 isn't 0.3 in floating point, and it reconciles.
    expect(reconciles({ column: "price", stated: 0.3, sum: 0.1 + 0.2 })).toBe(
      true,
    );
  });

  it("has no totals without a totals row", () => {
    expect(column(1, 2).totals).toBeNull();
  });

  it("makes column names safe for SQL, and unlike each other", () => {
    const { columns } = readSheet(
      xlsxFrom([
        ["Unit price", "Unit-Price", "2025", "Preço (R$)", "日付", 'x"; drop'],
        [1, 2, 3, 4, 5, 6],
      ]),
    );
    expect(columns.map(({ name }) => name)).toEqual([
      "unit_price",
      "unit_price_2",
      "c_2025",
      "preco_r",
      "column",
      "x_drop",
    ]);
  });

  it("refuses a sheet with no header, no rows or too many, and a broken file", () => {
    expect(() => readSheet(xlsxFrom([[1, 2]]))).toThrow("has no header row");
    expect(() => readSheet(xlsxFrom([["A", "B"]]))).toThrow("has no rows");
    expect(() =>
      readSheet(
        xlsxOf(
          `<sheetData><row r="${MAX_ROWS + 1}"><c><v>1</v></c></row></sheetData>`,
        ),
      ),
    ).toThrow("has more than 200,000 rows");
    expect(() =>
      readSheet(
        xlsxOf(`<sheetData><row><c r="ZZ1"><v>1</v></c></row></sheetData>`),
      ),
    ).toThrow("has more than 200 columns");
    expect(() => readSheet(xlsxOf("<sheetData>"))).toThrow();
  });

  it("caps the work a small file can ask for", () => {
    // Ranges over each other would make the reader fill the sheet for each,
    // and a backwards or broken one must not raise the cap.
    for (const odd of [[], ["A2:A1"], ["B2:A1", "A1:?"]]) {
      expect(() =>
        readSheet(
          xlsxFrom(
            [
              ["A", "B"],
              [1, 2],
            ],
            {
              merges: [...odd, ...Array.from({ length: 9 }, () => "A1:B2")],
            },
          ),
        ),
      ).toThrow("cover too much");
    }
    // 30,000 short rows, and one cell far to the right.
    const rows = Array.from(
      { length: 30_000 },
      (_, i) => `<row r="${i + 1}"><c><v>1</v></c></row>`,
    );
    expect(() =>
      readSheet(
        xlsxOf(
          `<sheetData>${rows.join("")}<row r="30001"><c r="GR30001"><v>1</v></c></row></sheetData>`,
        ),
      ),
    ).toThrow("has more than 5,000,000 cells");
  });
});

describe("saveSheet", () => {
  it("keeps the file, the columns and the totals as JSON the database can read", async () => {
    await query("delete from sheets");
    const bytes = salesExport(3);
    const sheet = readSheet(bytes);
    const saved = await saveSheet("sales.xlsx", bytes, sheet);
    expect(saved).toMatchObject({
      name: "sales.xlsx",
      rowCount: 3,
      columns: sheet.columns,
      totals: sheet.totals,
    });
    expect(await listSheets()).toEqual([saved]);
    const [row] = await query<{ kind: string; size: number }>(
      "select jsonb_typeof(columns) as kind, length(bytes) as size from sheets",
    );
    expect(row).toEqual({ kind: "array", size: bytes.length });
  });
});
