import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  approve,
  dryRun,
  formatChange,
  proposeRule,
  type Ask,
  type Sample,
} from "@/lib/rule-proposal";
import { parseRules } from "@/lib/rule-language";
import { RULES } from "@/lib/rules";

/** A model that answers with the given lines in turn, and records each call. */
function scripted(...lines: string[]) {
  const calls: { system: string; prompt: string }[] = [];
  const ask: Ask = async (system, prompt) => {
    calls.push({ system, prompt });
    const line = lines.shift();
    if (line === undefined) throw new Error("No more scripted lines.");
    return line;
  };
  return { ask, calls };
}

const GOOD =
  'rule route-dock on ticket when team missing and title matches "\\bdock\\b" do set team "operations"';

describe("proposeRule", () => {
  it("sends the grammar, the fields, the teams and the rules so far, and returns the checked rule", async () => {
    const { ask, calls } = scripted(`  ${GOOD}\n`);
    const { rule, line } = await proposeRule(
      "Send tickets about the dock to operations",
      ask,
    );

    expect(calls).toHaveLength(1);
    const { system, prompt } = calls[0];
    expect(prompt).toBe("Send tickets about the dock to operations");
    expect(system).toContain("NonemptyListOf<Condition, kwAnd>");
    expect(system).toContain("ticket: title, body");
    expect(system).toContain("invoice: vendor");
    expect(system).toContain("operations (Operations)");
    expect(system).toContain("rule route-operations on ticket");
    expect(rule).toEqual({
      id: "route-dock",
      on: "ticket",
      when: [
        { field: "team", missing: true },
        { field: "title", matches: "\\bdock\\b" },
      ],
      do: [{ set: { team: "operations" } }],
    });
    expect(line).toBe(
      'rule route-dock on ticket\n  when team missing and title matches "\\bdock\\b"\n  do set team "operations"',
    );
  });

  it("sends a line that doesn't parse back once, with the parser's error, and takes the fix", async () => {
    const { ask, calls } = scripted(
      'rule route-dock on ticket when team mising do set team "operations"',
      GOOD,
    );
    const { rule } = await proposeRule("dock tickets to operations", ask);

    expect(calls).toHaveLength(2);
    expect(calls[1].prompt).toContain("team mising");
    expect(calls[1].prompt).toMatch(/the proposed rule: Line 1, col \d+/);
    expect(calls[1].prompt).toContain(
      'Expected "over", "missing", or "matches"',
    );
    expect(rule.id).toBe("route-dock");
  });

  it("refuses after a second bad line, with both errors: a repeated id, then a team the customer lacks", async () => {
    const { ask, calls } = scripted(
      'rule route-finance on ticket when team missing do set team "finance"',
      'rule route-legal on ticket when team missing do set team "legal"',
    );
    const refusal = proposeRule("legal tickets to legal", ask);

    await expect(refusal).rejects.toThrow(/refused twice/);
    await expect(refusal).rejects.toThrow(/route-finance.*appears twice/);
    await expect(refusal).rejects.toThrow(/legal/);
    expect(calls).toHaveLength(2);
    expect(calls[1].prompt).toContain("appears twice");
  });

  it("refuses a field the kind doesn't have, read or written", async () => {
    const { ask, calls } = scripted(
      'rule route-x on ticket when amount over 5 do set team "finance"',
      "rule route-x on ticket when team missing do derive company from email",
    );
    const refusal = proposeRule("x", ask);

    await expect(refusal).rejects.toThrow(
      /names amount, which a ticket doesn't have[\s\S]*names email, company, which a ticket doesn't have/,
    );
    expect(calls[1].prompt).toContain("A ticket has: title, body");
  });

  it("refuses prose, a code fence or two rules as malformed, never repairing them", async () => {
    const { ask } = scripted(
      `\`\`\`\n${GOOD}\n\`\`\``,
      `${GOOD}\n${GOOD.replace("route-dock", "route-dock-2")}`,
    );
    await expect(proposeRule("dock", ask)).rejects.toThrow(
      /Expected exactly one rule, got 2/,
    );
  });
});

describe("dryRun", () => {
  const tickets: Sample[] = [
    {
      ref: "#162",
      record: { title: "Dock door stuck", team: null, labels: [] },
    },
    {
      ref: "#163",
      record: { title: "Refund for order", team: "finance", labels: [] },
    },
    { ref: "#164", record: { title: "dock lights out", team: "", labels: [] } },
  ];

  it("lists what the rule alone would change on 2 of 3 tickets, and writes nothing", async () => {
    const { rule } = await proposeRule("dock", scripted(GOOD).ask);
    const before = structuredClone(tickets);
    const result = dryRun(rule, tickets);

    expect(result.map((r) => r.ref)).toEqual(["#162", "#164"]);
    expect(formatChange(result[0].ref, result[0].changes[0])).toBe(
      '#162: team null → "operations"',
    );
    expect(formatChange(result[1].ref, result[1].changes[0])).toBe(
      '#164: team "" → "operations"',
    );
    expect(tickets).toEqual(before);
  });

  it("says when it would change nothing, and lists a flag", () => {
    const [phone] = RULES;
    expect(dryRun(phone, tickets)).toEqual([]);
    const flag = { ...RULES[2], id: "flag" };
    expect(
      dryRun(flag, [
        { ref: "a.pdf", record: { currency: "USD", total: 9000 } },
      ]),
    ).toEqual([{ ref: "a.pdf", changes: [], flags: ["total"] }]);
  });
});

describe("approve", () => {
  const copy = () => {
    const file = path.join(
      mkdtempSync(path.join(tmpdir(), "rules-")),
      "c.rules",
    );
    writeFileSync(
      file,
      readFileSync("content/customers/fieldstone-supply.rules"),
    );
    return file;
  };

  it("appends the printed rule, leaving a file that parses with the product's", async () => {
    const file = copy();
    const before = readFileSync(file, "utf8");
    const { rule, line } = await proposeRule("dock", scripted(GOOD).ask);

    expect(approve(rule, file)).toBe(line);
    const after = readFileSync(file, "utf8");
    expect(after.startsWith(before)).toBe(true);
    expect(after.slice(before.length)).toBe(`\n${line}\n`);
    expect(
      parseRules(after)
        .map((r) => r.id)
        .at(-1),
    ).toBe("route-dock");
    expect(parseRules(after)).toHaveLength(parseRules(before).length + 1);
  });

  it("refuses a rule the file already has, and leaves the file as it was", async () => {
    const file = copy();
    const before = readFileSync(file, "utf8");
    const { rule } = await proposeRule("dock", scripted(GOOD).ask);
    approve(rule, file);
    const once = readFileSync(file, "utf8");

    expect(() => approve(rule, file)).toThrow(/route-dock.*appears twice/);
    expect(readFileSync(file, "utf8")).toBe(once);
    expect(once).not.toBe(before);
  });
});
