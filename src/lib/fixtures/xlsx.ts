import { strToU8, zipSync } from "fflate";

/** A cell to write: a value, a formula with or without its result, or an error. */
export type Input =
  | string
  | number
  | boolean
  | Date
  | null
  | { formula: string; result?: number }
  | { error: string };

const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const letter = (column: number): string =>
  (column >= 26 ? letter(Math.floor(column / 26) - 1) : "") +
  String.fromCharCode(65 + (column % 26));

const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

/** Style 1 is a date, 2 a date and time, 3 a duration. */
const STYLES = `<styleSheet xmlns="${MAIN}"><numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd hh:mm"/><numFmt numFmtId="165" formatCode="[h]:mm"/></numFmts><fonts count="1"><font/></fonts><fills count="1"><fill/></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="14" applyNumberFormat="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="165" applyNumberFormat="1"/></cellXfs></styleSheet>`;

/** An Excel file with this XML as its worksheet, and no shared strings. */
export const xlsxOf = (
  sheet: string,
  strings: string[] = [],
  date1904 = false,
) =>
  zipSync({
    "[Content_Types].xml": strToU8(
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>`,
    ),
    "_rels/.rels": strToU8(
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ),
    "xl/workbook.xml": strToU8(
      `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><workbookPr${date1904 ? ' date1904="1"' : ""}/><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    ),
    "xl/_rels/workbook.xml.rels": strToU8(
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rId3" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
    ),
    "xl/styles.xml": strToU8(STYLES),
    "xl/sharedStrings.xml": strToU8(
      `<sst xmlns="${MAIN}">${strings.map((text) => `<si><t xml:space="preserve">${escape(text)}</t></si>`).join("")}</sst>`,
    ),
    "xl/worksheets/sheet1.xml": strToU8(
      `<worksheet xmlns="${MAIN}">${sheet}</worksheet>`,
    ),
  }) as Uint8Array<ArrayBuffer>;

/** An Excel file with these rows, as Excel writes one. */
export function xlsxFrom(
  rows: Input[][],
  {
    merges = [],
    date1904 = false,
  }: { merges?: string[]; date1904?: boolean } = {},
): Uint8Array<ArrayBuffer> {
  const strings = new Map<string, number>();
  const cell = (value: Input, ref: string): string => {
    if (value === null) return "";
    if (typeof value === "string") {
      if (!strings.has(value)) strings.set(value, strings.size);
      return `<c r="${ref}" t="s"><v>${strings.get(value)}</v></c>`;
    }
    if (typeof value === "number") return `<c r="${ref}"><v>${value}</v></c>`;
    if (typeof value === "boolean") {
      return `<c r="${ref}" t="b"><v>${Number(value)}</v></c>`;
    }
    if (value instanceof Date) {
      const serial =
        value.getTime() / 86_400_000 + 25_569 - (date1904 ? 1_462 : 0);
      return `<c r="${ref}" s="${serial % 1 ? 2 : 1}"><v>${serial}</v></c>`;
    }
    if ("error" in value) {
      return `<c r="${ref}" t="e"><v>${value.error}</v></c>`;
    }
    const result = value.result === undefined ? "" : `<v>${value.result}</v>`;
    return `<c r="${ref}"><f>${escape(value.formula)}</f>${result}</c>`;
  };
  const data = rows
    .map(
      (row, r) =>
        `<row r="${r + 1}">${row.map((value, c) => cell(value, `${letter(c)}${r + 1}`)).join("")}</row>`,
    )
    .join("");
  const merged = merges.length
    ? `<mergeCells>${merges.map((ref) => `<mergeCell ref="${ref}"/>`).join("")}</mergeCells>`
    : "";
  return xlsxOf(
    `<sheetData>${data}</sheetData>${merged}`,
    [...strings.keys()],
    date1904,
  );
}

export type Order = {
  order: string;
  date: Date;
  region: string;
  rep: string;
  channel: string;
  product: string;
  units: number;
  /** In cents, like the total, so sums are exact. */
  price: number;
  discount: number;
  total: number;
};

/** A made-up year of sales over every day of 2025, the same every time. */
export function salesOrders(count: number): Order[] {
  let seed = 2025;
  const random = () => {
    seed = (seed * 1_664_525 + 1_013_904_223) % 2 ** 32;
    return seed / 2 ** 32;
  };
  const pick = <T>(list: readonly T[]) =>
    list[Math.floor(random() * list.length)];
  return Array.from({ length: count }, (_, i) => {
    const units = 1 + Math.floor(random() * 40);
    const price = 500 + Math.floor(random() * 20_000);
    const discount = pick([0, 0, 0.05, 0.1]);
    return {
      order: `SO-${100_001 + i}`,
      units,
      price,
      discount,
      total: Math.round(units * price * (1 - discount)),
      date: new Date(Date.UTC(2025, 0, 1 + Math.floor(random() * 365))),
      region: pick(["North", "South", "East", "West"]),
      rep: pick([
        "Ana Reyes",
        "Ben Okafor",
        "Chen Li",
        "Dia Marsh",
        "Eli Novak",
      ]),
      channel: pick(["Web", "Phone", "Store"]),
      product: pick([
        "Wall shelf",
        "Pine board",
        "Steel bracket",
        "Corner rail",
      ]),
    };
  });
}

/**
 * Those orders as a system exports them: a merged title, a blank row, the
 * header, the orders and a totals row.
 */
export function salesExport(count: number): Uint8Array<ArrayBuffer> {
  const orders = salesOrders(count);
  const sum = (of: "units" | "total") =>
    orders.reduce((total, order) => total + order[of], 0);
  const last = count + 3;
  return xlsxFrom(
    [
      ["Sales 2025"],
      [],
      [
        "Order",
        "Date",
        "Region",
        "Sales rep",
        "Channel",
        "Product",
        "Units",
        "Unit price",
        "Discount",
        "Total",
      ],
      ...orders.map((o, i): Input[] => [
        o.order,
        o.date,
        o.region,
        o.rep,
        o.channel,
        o.product,
        o.units,
        o.price / 100,
        o.discount,
        {
          formula: `G${i + 4}*H${i + 4}*(1-I${i + 4})`,
          result: o.total / 100,
        },
      ]),
      [
        "Total",
        null,
        null,
        null,
        null,
        null,
        { formula: `SUM(G4:G${last})`, result: sum("units") },
        null,
        null,
        { formula: `SUM(J4:J${last})`, result: sum("total") / 100 },
      ],
    ],
    { merges: ["A1:J1"] },
  );
}
