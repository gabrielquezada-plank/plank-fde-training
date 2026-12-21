import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";

import { KINDS } from "@/lib/document-model";
import {
  evaluate,
  Expected,
  row,
  type Row,
  same,
  score,
  summary,
} from "@/lib/extract-eval";

const DIR = join(process.cwd(), "content/eval/documents");

/** A model that answers each call with the next reply. */
function scripted(...replies: unknown[]) {
  let index = 0;
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text: JSON.stringify(replies[index++]) }],
      finishReason: { unified: "stop", raw: undefined },
      usage: {
        inputTokens: {
          total: 1000,
          noCache: 1000,
          cacheRead: undefined,
          cacheWrite: undefined,
        },
        outputTokens: { total: 50, text: 50, reasoning: undefined },
      },
      warnings: [],
    }),
  });
}

describe("same", () => {
  it("finds the expected text in the extracted one, ignoring case and spacing", () => {
    expect(same("INV-4471", "inv-4471")).toBe(true);
    expect(same("Priya Shah", "Priya  Shah <priya@northwind.example>")).toBe(
      true,
    );
    expect(same("Acme Supplies Co.", "Acme Supplies")).toBe(false);
    expect(same("complaint", "request")).toBe(false);
    expect(same("2", 2)).toBe(true);
    expect(same("x", null)).toBe(false);
  });

  it("compares numbers to the cent", () => {
    expect(same(1551.35, 1551.35)).toBe(true);
    expect(same(1070.1, 1070.1000001)).toBe(true);
    expect(same(1551.35, 1551.3)).toBe(false);
    expect(same(1551.35, "1551.35")).toBe(false);
  });

  it("needs null for null, every expected item in a list, every field of a record", () => {
    expect(same(null, null)).toBe(true);
    expect(same(null, undefined)).toBe(true);
    expect(same(null, "2026-10-31")).toBe(false);
    expect(
      same(
        ["finance@workbot.example"],
        ["WorkBot Finance <finance@workbot.example>", "cc@workbot.example"],
      ),
    ).toBe(true);
    expect(same(["a", "b"], ["a"])).toBe(false);
    expect(
      same(
        [{ label: "Visitor name", value: "Tomás Reyes" }],
        [
          { label: "Host", value: "Priya Shah" },
          { label: "Visitor Name", value: "Tomás Reyes" },
        ],
      ),
    ).toBe(true);
    expect(
      same(
        { min: 38000, max: 45000, period: "year" },
        { min: 38000, max: 45000, currency: "EUR", period: "year" },
      ),
    ).toBe(true);
    expect(same({ min: 24, period: "hour" }, { min: 24, period: "year" })).toBe(
      false,
    );
    expect(same({ name: "Acme" }, null)).toBe(false);
  });
});

describe("score and summary", () => {
  it("counts the top-level fields right and names the wrong ones", () => {
    expect(
      score(
        { number: "INV-4471", total: 1551.35, due: "2026-10-31" },
        { number: "INV-4471", total: 1551.35, due: "2026-11-30" },
      ),
    ).toEqual({ right: 2, scored: 3, wrong: ["due"] });
  });

  it("prints a row and the closing line with the percentage", () => {
    const base = {
      got: {},
      usage: { inputTokens: 0, outputTokens: 0 },
    };
    const rows: Row[] = [
      {
        ...base,
        file: "a.html",
        expected: "invoice",
        classified: "invoice",
        right: 5,
        scored: 5,
        wrong: [],
      },
      {
        ...base,
        file: "b.txt",
        expected: "email",
        classified: "letter",
        right: 3,
        scored: 5,
        wrong: ["intent", "to"],
      },
    ];
    expect(row(rows[0])).toBe("| a.html | invoice | invoice | 5/5 | — |");
    expect(row(rows[1])).toBe(
      "| b.txt | email | **letter** | 3/5 | intent, to |",
    );
    expect(summary(rows)).toBe("Kinds: 1/2 · Fields: 8/10 (80%)");
  });
});

describe("expected.json", () => {
  const expected = Expected.parse(
    JSON.parse(readFileSync(join(DIR, "expected.json"), "utf8")),
  );

  it("lists 30 documents of the 4 kinds, each with a file", () => {
    const files = Object.keys(expected);
    expect(files).toHaveLength(30);
    for (const file of files)
      expect(existsSync(join(DIR, file)), file).toBe(true);
    const count = (kind: string) =>
      Object.values(expected).filter((d) => d.kind === kind).length;
    expect(KINDS.map(count)).toEqual([9, 8, 6, 7]);
    expect(expected["email-1.txt"].fields).toMatchObject({
      intent: "complaint",
      urgency: "high",
    });
  });

  it("checks only fields the kind's schema has", async () => {
    const { schemas } = await import("@/lib/document-model");
    for (const [file, { kind, fields }] of Object.entries(expected)) {
      for (const field of Object.keys(fields)) {
        expect(Object.keys(schemas[kind].shape), `${file} ${field}`).toContain(
          field,
        );
      }
    }
  });
});

describe("evaluate", () => {
  it("classifies, extracts with the expected kind's schema, and scores a row", async () => {
    const data = {
      from: "Priya Shah <priya@northwind.example>",
      to: ["orders@acme-supplies.example"],
      subject: "Order 5521 arrived damaged",
      intent: "request",
      actions: ["Send 3 replacements"],
      urgency: "high",
    };
    const model = scripted(
      { kind: "email" },
      {
        data,
        confidence: Object.keys(data).map((field) => ({ field, score: 0.9 })),
      },
    );

    const result = await evaluate(
      "email-1.txt",
      { kind: "text", text: "From: Priya Shah ..." },
      {
        kind: "email",
        fields: { from: "Priya Shah", intent: "complaint", urgency: "high" },
        source: "golden",
        smoke: false,
      },
      model,
    );

    expect(result).toMatchObject({
      classified: "email",
      right: 2,
      scored: 3,
      wrong: ["intent"],
      got: { intent: "request" },
      usage: { inputTokens: 2000, outputTokens: 100 },
    });
  });
});
