import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { z } from "zod";

import type { Kind } from "@/lib/document-model";
import { DOCUMENTS_DIR, rendered } from "@/lib/eval-documents";
import type { Given } from "@/lib/extract";
import { Expected } from "@/lib/extract-eval";
import { WORD } from "@/lib/files";
import { docxFrom } from "@/lib/fixtures/docx";
import { type Order, salesExport, salesOrders } from "@/lib/fixtures/xlsx";

/**
 * What `pnpm formats` measures each path on: 10 invoices as typed and as
 * scanned PDFs, 10 Word contracts, and 5 questions on a large export. All
 * are made up, and each expected answer is written by hand or computed in
 * code, never by a model or by the database under test.
 */

/** A document to read, with the file's name and what it holds. */
export type Case = {
  file: string;
  kind: Kind;
  fields: Record<string, unknown>;
  given: Extract<Given, { kind: "file" }>;
};

const EVAL_DIR = join(DOCUMENTS_DIR, "..");

/** The tenth invoice: 2 pages, and a vendor's name broken over a narrow column. */
const TENTH = {
  file: "invoice-10.html",
  path: join(EVAL_DIR, "invoice-10.html"),
  fields: {
    vendor: { name: "Bayfront Electrical Wholesale Supply" },
    number: "BE-20877",
    issued: "2026-11-30",
    due: "2026-12-30",
    currency: "USD",
    total: 1624.32,
  },
};

/** The extraction eval's 9 invoices and the tenth, each printed both ways. */
export async function invoices(): Promise<{ typed: Case[]; scans: Case[] }> {
  const expected = Expected.parse(
    JSON.parse(await readFile(join(DOCUMENTS_DIR, "expected.json"), "utf8")),
  );
  const labeled = [
    ...Object.entries(expected)
      .filter(([, { kind }]) => kind === "invoice")
      .map(([file, { fields }]) => ({
        file,
        path: join(DOCUMENTS_DIR, file),
        fields,
      })),
    TENTH,
  ];
  const pages = await Promise.all(
    labeled.map(async ({ file, path, fields }) => ({
      name: file.replace(".html", ""),
      kind: "invoice" as const,
      fields,
      html: await readFile(path, "utf8"),
    })),
  );
  const typed: Case[] = [];
  const scans: Case[] = [];
  const both = pages.flatMap((page) => [
    { ...page, scan: false },
    { ...page, scan: true },
  ]);
  for await (const { page, source } of rendered(both)) {
    if (source.kind !== "file") throw new Error("Chrome printed no file.");
    (page.scan ? scans : typed).push({
      file: `${page.name}${page.scan ? "-scan" : ""}.pdf`,
      kind: page.kind,
      fields: page.fields,
      given: source,
    });
  }
  return { typed, scans };
}

const Contracts = z.array(
  z.object({
    id: z.string(),
    /** With its tracked changes marked: [+inserted+] and [-deleted-]. */
    paragraphs: z.array(z.string()),
    fields: z.record(z.string(), z.unknown()),
  }),
);

export async function contracts(): Promise<Case[]> {
  const list = Contracts.parse(
    JSON.parse(await readFile(join(EVAL_DIR, "contracts.json"), "utf8")),
  );
  return list.map(({ id, paragraphs, fields }) => ({
    file: `contract-${id}.docx`,
    kind: "contract",
    fields,
    given: {
      kind: "file",
      data: docxFrom(paragraphs, "Reviewer"),
      mediaType: WORD,
    },
  }));
}

export const ORDERS = 50_000;
export const sales = () => salesExport(ORDERS);

export type Question = {
  question: string;
  /** What a right answer names, when the question asks which. */
  name?: string;
  figure: number;
};

/** The questions, answered in code over the orders before they are a file. */
export function questions(orders: Order[] = salesOrders(ORDERS)): Question[] {
  const month = ({ date }: Order) => date.getUTCMonth();
  const sum = (list: Order[], of: "units" | "total") =>
    list.reduce((total, order) => total + order[of], 0);
  /** The group with the largest sum. */
  const top = (
    list: Order[],
    by: "rep" | "product",
    of: "units" | "total",
  ): [string, number] =>
    [...Map.groupBy(list, (order) => order[by])]
      .map(([name, group]): [string, number] => [name, sum(group, of)])
      .reduce((best, next) => (next[1] > best[1] ? next : best));

  const december = orders.filter((order) => month(order) === 11);
  const [rep, revenue] = top(december, "rep", "total");
  const spring = orders.filter((o) => month(o) >= 3 && month(o) <= 5);
  const [product, units] = top(spring, "product", "units");
  const phone = orders.filter(({ channel }) => channel === "Phone");
  return [
    {
      question:
        "Which sales rep brought in the most revenue in December, and how much?",
      name: rep,
      figure: revenue / 100,
    },
    {
      question: "How many orders came from the West region through the Web?",
      figure: orders.filter((o) => o.region === "West" && o.channel === "Web")
        .length,
    },
    {
      question:
        "Which product sold the most units from April to June, and how many?",
      name: product,
      figure: units,
    },
    {
      question: "What was the average total of a Phone order?",
      figure: sum(phone, "total") / phone.length / 100,
    },
    {
      question: "How much revenue came in on 31 October 2025?",
      figure:
        sum(
          orders.filter(
            ({ date }) => date.toISOString().slice(0, 10) === "2025-10-31",
          ),
          "total",
        ) / 100,
    },
  ];
}

const SCALES: Record<string, number> = {
  k: 1e3,
  thousand: 1e3,
  m: 1e6,
  million: 1e6,
};

/**
 * Whether a text states the figure, to the precision it writes it in: "$2.2
 * million" states 2,199,846, and "2,785 orders" doesn't state 2,784. A
 * rounded amount needs 2 digits, since "2 million" fits too much, and one
 * written in full, such as 2,200,000, claims every digit.
 */
export function states(text: string, figure: number): boolean {
  const numbers = text.matchAll(
    /(?<![\w.,-])\$?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?)(?!\.?\d|,\d{3}|\s*%)(?:\s?(k|thousand|m|million)\b)?/gi,
  );
  return [...numbers].some(([, written, decimals = "", scale]) => {
    const digits = written.replaceAll(",", "");
    if (scale && digits.replace(".", "").length < 2) return false;
    const times = scale ? SCALES[scale.toLowerCase()] : 1;
    const unit = times / 10 ** decimals.length;
    // The margin is for floating point: half a cent isn't stored exactly.
    return Math.abs(Number(digits) * times - figure) <= unit * 0.500001;
  });
}

/** Whether an answer names what the code found and states its figure. */
export const answers = (text: string | null, { name, figure }: Question) =>
  text !== null &&
  (!name || text.toLowerCase().includes(name.toLowerCase())) &&
  states(text, figure);

export type Difference = { field: string; text: unknown; file: unknown };

/**
 * Where 2 readings of one document differ, by field, such as vendor.name or
 * lines.0.amount. Case and spacing don't count.
 */
export function differences(text: unknown, file: unknown): Difference[] {
  const left = leaves(text);
  const right = leaves(file);
  const plain = (value: unknown) =>
    typeof value === "string"
      ? value.toLowerCase().replace(/\s+/g, " ").trim()
      : value;
  return [...new Set([...left.keys(), ...right.keys()])]
    .filter((field) => plain(left.get(field)) !== plain(right.get(field)))
    .map((field) => ({
      field,
      text: left.get(field) ?? null,
      file: right.get(field) ?? null,
    }));
}

function leaves(value: unknown, at = ""): Map<string, unknown> {
  if (typeof value !== "object" || value === null) {
    // A missing field and a null one say the same.
    return new Map(value == null ? [] : [[at, value]]);
  }
  return new Map(
    Object.entries(value).flatMap(([key, inner]) => [
      ...leaves(inner, at ? `${at}.${key}` : key),
    ]),
  );
}
