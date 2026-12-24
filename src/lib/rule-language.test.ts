import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { parseRules, printRules, type ParsedRule } from "@/lib/rule-language";
import { loadRules, RULES } from "@/lib/rules";

const read = (file: string) => readFileSync(file, "utf8");
const one = (text: string) => parseRules(text)[0];
const rule = (when: string, act: string) =>
  one(`rule r on ticket when ${when} do ${act}`);

describe("parseRules, production by production", () => {
  it("reads a rule's id and kind", () => {
    for (const kind of ["ticket", "contact", "invoice"]) {
      expect(one(`rule a-1 on ${kind} when x missing do flag x`)).toMatchObject(
        { id: "a-1", on: kind },
      );
    }
  });

  it("reads matches, missing and over", () => {
    expect(rule('title matches "^a$"', "flag x").when).toEqual([
      { field: "title", matches: "^a$" },
    ]);
    expect(rule("team missing", "flag x").when).toEqual([
      { field: "team", missing: true },
    ]);
    expect(rule("total over 5000", "flag x").when).toEqual([
      { field: "total", over: 5000 },
    ]);
    expect(rule("total over 12.5", "flag x").when).toEqual([
      { field: "total", over: 12.5 },
    ]);
  });

  it("joins conditions and actions with and, in order", () => {
    const r = rule(
      'team missing and labels matches "x"',
      'set team "support" and flag team',
    );
    expect(r.when).toHaveLength(2);
    expect(r.do).toEqual([{ set: { team: "support" } }, { flag: "team" }]);
  });

  it("reads each action", () => {
    expect(rule("x missing", 'set team "finance"').do).toEqual([
      { set: { team: "finance" } },
    ]);
    expect(rule("x missing", "normalize phone").do).toEqual([
      { normalizePhone: "phone" },
    ]);
    expect(rule("x missing", "derive company from email").do).toEqual([
      { companyFromEmail: true },
    ]);
    expect(rule("x missing", "flag total").do).toEqual([{ flag: "total" }]);
  });

  it("skips comments and spaces, and lets a rule span lines", () => {
    const text = `# heading
rule a on ticket   # trailing comment
  when x missing
   and y missing
  do flag x

rule b on ticket when z missing do flag z`;
    expect(parseRules(text).map((r) => r.id)).toEqual(["a", "b"]);
  });

  it("reads an empty file, or only comments, as no rules", () => {
    expect(parseRules("")).toEqual([]);
    expect(parseRules("# nothing yet\n\n")).toEqual([]);
  });

  it("allows a name that starts with a keyword", () => {
    expect(rule("online missing", "flag order").when).toEqual([
      { field: "online", missing: true },
    ]);
  });
});

describe("strings", () => {
  it('decodes \\" and \\\\, and keeps any other escape', () => {
    expect(rule('x matches "say \\"hi\\""', "flag x").when[0]).toEqual({
      field: "x",
      matches: 'say "hi"',
    });
    expect(rule('x matches "a\\\\b"', "flag x").when[0]).toEqual({
      field: "x",
      matches: "a\\b",
    });
    expect(rule('x matches "\\d+\\.\\b"', "flag x").when[0]).toEqual({
      field: "x",
      matches: "\\d+\\.\\b",
    });
  });

  it("prints quotes and backslashes escaped, and parses them back", () => {
    const tricky: ParsedRule = {
      id: "t",
      on: "ticket",
      when: [{ field: "x", matches: 'a "q" \\d \\\\ end' }],
      do: [{ set: { team: 'b"\\' } }],
    };
    const printed = printRules([tricky]);
    expect(printed).toContain('"a \\"q\\" \\d \\\\\\ end"');
    expect(parseRules(printed)).toEqual([tricky]);
  });
});

describe("errors", () => {
  const fails = (text: string) => {
    try {
      parseRules(text, "content/x.rules");
    } catch (error) {
      return (error as Error).message;
    }
    throw new Error("parsed");
  };

  it("names the file, the line and the column of a typo", () => {
    const message = fails(
      "rule x on ticket\n  when team mising\n  do flag x\n",
    );
    expect(message).toMatch(/^content\/x\.rules: Line 2, col 13:/);
    expect(message).toContain('Expected "over", "missing", or "matches"');
  });

  it("refuses a keyword as a name", () => {
    expect(fails("rule do on ticket when x missing do flag x")).toMatch(
      /Line 1, col 6:[\s\S]*Expected a name/,
    );
    expect(fails("rule a on ticket when and missing do flag x")).toMatch(
      /Line 1, col 23/,
    );
  });

  it("refuses an unknown kind, an unknown action and a rule without do", () => {
    expect(fails("rule a on order when x missing do flag x")).toMatch(
      /Line 1, col 11/,
    );
    expect(fails("rule a on ticket when x missing do close x")).toMatch(
      /Line 1, col 36/,
    );
    expect(fails("rule a on ticket when x missing")).toMatch(/Line 1, col 32/);
  });

  it("refuses an unclosed string and a bad number", () => {
    expect(fails('rule a on ticket when x matches "open\n do flag x')).toMatch(
      /Line 1/,
    );
    expect(fails("rule a on ticket when x over 1. do flag x")).toMatch(
      /Line 1, col 31/,
    );
  });

  it("refuses uppercase in a name", () => {
    expect(fails("rule Route on ticket when x missing do flag x")).toMatch(
      /Line 1, col 6/,
    );
  });
});

describe("the files", () => {
  const files = [
    "content/rules.rules",
    "content/customers/fieldstone-supply.rules",
    "content/customers/harbor-dental.rules",
  ];

  it.each(files)("parses %s", (file) => {
    expect(parseRules(read(file), file).length).toBeGreaterThan(0);
  });

  it.each(files)(
    "round-trips %s: printed, then parsed, is the same table",
    (file) => {
      const table = parseRules(read(file), file);
      expect(parseRules(printRules(table))).toEqual(table);
    },
  );

  it("gives the engine the whole table: the product's rules first, then the customer's", () => {
    expect(RULES.map((r) => r.id)).toEqual([
      "phone-e164",
      "company-from-email",
      "invoice-over-5000",
      "label-finance",
      "label-support",
      "label-operations",
      "route-finance",
      "route-support",
      "route-operations",
      "finance-duplicate-charge",
    ]);
    expect(RULES[0].when).toEqual([
      { field: "phone", matches: "(\\d\\D*){7,}" },
    ]);
    expect(parseRules(printRules(RULES))).toEqual(RULES);
  });

  it("parses the examples in docs/config.md, which the schema accepts", () => {
    const doc = read("docs/config.md");
    // The how-to's rule is indented inside its list; the reference's isn't.
    const [howTo, reference] = [
      "## How to add a rule",
      "### Each production, by example",
    ].map((heading) => {
      const example = doc.split(`\n${heading}\n`)[1].split("```")[1];
      return parseRules(example.replace(/^text\n/, ""), "docs/config.md");
    });
    expect(howTo.map((r) => r.id)).toEqual(["route-pallets"]);
    expect(loadRules([], howTo)).toHaveLength(1);
    expect(reference.map((r) => r.id)).toEqual([
      "phone-e164",
      "company-from-email",
      "invoice-over-5000",
      "route-finance",
    ]);
    expect(loadRules([], reference)).toHaveLength(4);
  });
});
