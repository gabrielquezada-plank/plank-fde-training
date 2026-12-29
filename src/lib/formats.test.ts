import { describe, expect, it } from "vitest";

import { schemas } from "@/lib/document-model";
import { changesIn, docxText } from "@/lib/docx";
import { route } from "@/lib/extract";
import { type Order, salesExport, salesOrders } from "@/lib/fixtures/xlsx";
import {
  answers,
  contracts,
  differences,
  questions,
  states,
} from "@/lib/formats";
import { readSheet } from "@/lib/sheets";

describe("states", () => {
  it.each([
    ["Revenue was $2.2 million.", 2_199_846],
    ["about 2.20 million", 2_199_846],
    ["$2,199,846.00", 2_199_846],
    ["2,199,846", 2_199_846.31],
    ["$2199846.31", 2_199_846.31],
    ["roughly 2,200k in all", 2_199_846],
    ["2,784 orders in 2025.", 2_784],
    ["It was 7.", 7],
    ["$1,234.57", 1_234.565],
  ])("%s states %d", (text, figure) => {
    expect(states(text, figure)).toBe(true);
  });

  it.each([
    ["2,785 orders", 2_784],
    ["$2.3 million", 2_199_846],
    ["$2 million", 2_199_846],
    ["2,200,000", 2_199_846],
    ["$2,199,846.30", 2_199_846.31],
    ["2,199", 2_199_846],
    ["order SO-2784", 2_784],
    ["12% of orders", 12],
    ["1.2%", 1],
    ["12,784 orders", 2_784],
    ["no figure", 0],
  ])("%s doesn't state %d", (text, figure) => {
    expect(states(text, figure)).toBe(false);
  });
});

describe("answers", () => {
  const question = { question: "Who?", name: "Ben Okafor", figure: 20.5 };
  it("needs the name, the figure and an answer", () => {
    expect(answers("ben okafor, with $20.50", question)).toBe(true);
    expect(answers("Ana Reyes, with $20.50", question)).toBe(false);
    expect(answers("Ben Okafor, with $21.50", question)).toBe(false);
    expect(answers(null, question)).toBe(false);
  });
});

describe("the export", () => {
  it("is the same every time, and covers every day of the year", () => {
    const orders = salesOrders(50_000);
    expect(salesOrders(50_000)).toEqual(orders);
    const days = new Set(orders.map(({ date }) => date.toISOString()));
    expect(days.size).toBe(365);
  });

  it("holds the orders the answers are computed from", () => {
    const { rows, totals } = readSheet(salesExport(200));
    const orders = salesOrders(200);
    expect(rows.map((row) => row[0])).toEqual(orders.map((o) => o.order));
    expect(rows.map((row) => row[9])).toEqual(orders.map((o) => o.total / 100));
    expect(totals?.every(({ stated }) => stated !== null)).toBe(true);
  });

  it("is answered in code", () => {
    const order = (date: string, more: Partial<Order>): Order => ({
      order: "SO-1",
      date: new Date(date),
      region: "West",
      rep: "Ana",
      channel: "Web",
      product: "Shelf",
      units: 1,
      price: 100,
      discount: 0,
      total: 100,
      ...more,
    });
    const found = questions([
      order("2025-12-31", { rep: "Ben", total: 150 }),
      order("2025-12-01", { total: 100 }),
      order("2025-11-30", { total: 900, region: "East" }),
      order("2025-06-30", { product: "Rail", units: 5, channel: "Phone" }),
      order("2025-07-01", { units: 50, channel: "Phone", total: 201 }),
      order("2025-04-01", { units: 4 }),
      order("2025-10-31", { total: 1_234 }),
    ]);
    expect(found.map(({ name, figure }) => [name, figure])).toEqual([
      ["Ben", 1.5],
      [undefined, 4],
      ["Rail", 5],
      [undefined, 1.505],
      [undefined, 12.34],
    ]);
  });
});

describe("the contracts", () => {
  it("are 10 Word files that go as text, labeled with fields of the schema", async () => {
    const list = await contracts();
    expect(list).toHaveLength(10);
    const known = Object.keys(schemas.contract.shape);
    for (const { fields, given } of list) {
      expect(known).toEqual(expect.arrayContaining(Object.keys(fields)));
      expect((await route(given)).path).toBe("text");
    }
    const changed = list.filter(
      ({ given }) => changesIn(docxText(given.data)).length > 0,
    );
    expect(changed).toHaveLength(9);
  });
});

describe("differences", () => {
  it("lists each field that differs, with what each gave", () => {
    const text = {
      vendor: { name: "Bayfront Electrical", phone: null },
      total: 5,
      lines: [{ amount: 5 }],
    };
    const file = {
      vendor: { name: "Bayfront Electrical Wholesale" },
      total: 5,
      lines: [{ amount: 5 }, { amount: 0 }],
    };
    expect(differences(text, file)).toEqual([
      {
        field: "vendor.name",
        text: "Bayfront Electrical",
        file: "Bayfront Electrical Wholesale",
      },
      { field: "lines.1.amount", text: null, file: 0 },
    ]);
    expect(differences({ a: "Net  30" }, { a: "net 30" })).toEqual([]);
  });
});
