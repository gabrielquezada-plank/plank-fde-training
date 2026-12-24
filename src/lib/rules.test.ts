import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { customer } from "@/lib/customer";
import {
  applyRules,
  companyFromEmail,
  e164,
  loadRules,
  RULES,
  Rules,
} from "@/lib/rules";
import { parseRules } from "@/lib/rule-language";

/** The product's rules, as the engine runs them. */
const file = {
  rules: parseRules(readFileSync("content/rules.rules", "utf8")),
};

const ticket = (title: string, team: string | null = null) => ({
  title,
  team,
  labels: [],
});

describe("the table", () => {
  it("has 10 rules, the product's then the customer's, setting only real teams", () => {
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
    const teams = customer.teams.map((t) => t.id);
    for (const rule of RULES)
      for (const action of rule.do)
        if ("set" in action && action.set.team)
          expect(teams).toContain(action.set.team);
  });

  it("refuses a duplicate id, naming it", () => {
    const twice = { rules: [file.rules[0], file.rules[0]] };

    expect(() => Rules.parse(twice)).toThrow(/phone-e164.*appears twice/);
  });

  it("refuses a product rule that names a team, and an id the customer's rules reuse", () => {
    const team = {
      id: "route-legal",
      on: "ticket",
      when: [{ field: "team", missing: true }],
      do: [{ set: { team: "support" } }],
    };
    expect(() => loadRules([team])).toThrow(
      /rule "route-legal" sets a team\. The product's rules name no team/,
    );
    expect(() =>
      loadRules(file.rules, [{ ...team, id: "phone-e164" }]),
    ).toThrow(/phone-e164.*appears twice/);
    expect(loadRules(file.rules, [team]).map((r) => r.id)).toEqual([
      ...file.rules.map((r) => r.id),
      "route-legal",
    ]);
  });

  it("refuses a team that isn't the customer's, naming the rule", () => {
    const rule = {
      id: "route-legal",
      on: "ticket",
      when: [{ field: "team", missing: true }],
      do: [{ set: { team: "legal" } }],
    };

    expect(() => Rules.parse({ rules: [rule] })).toThrow(
      /route-legal.*sets team.*legal.*which is no team/,
    );
  });

  it("refuses an unknown condition or a pattern that isn't valid", () => {
    const bad = (when: unknown) => ({
      rules: [{ id: "x", on: "ticket", when: [when], do: [{ flag: "total" }] }],
    });

    expect(() => Rules.parse(bad({ field: "title", contains: "x" }))).toThrow();
    expect(() => Rules.parse(bad({ field: "title", matches: "(" }))).toThrow(
      "pattern that isn't valid",
    );
  });
});

describe("e164", () => {
  it.each([
    ["(510) 555-0142", "+15105550142"],
    ["510.555.0142", "+15105550142"],
    ["1 510 555 0142", "+15105550142"],
    ["+1 (510) 555-0142", "+15105550142"],
    ["+44 20 7946 0958", "+442079460958"],
    ["555-0142", "+5550142"],
    ["555-014", null],
    ["ext. 12", null],
  ])("reads %s as %s", (typed, stored) => {
    expect(e164(typed)).toBe(stored);
  });
});

describe("companyFromEmail", () => {
  it("reads a domain as a label, and leaves one run together as one word", () => {
    expect(companyFromEmail("dana@brightline-retail.example")).toBe(
      "Brightline Retail",
    );
    expect(companyFromEmail("ap@cascadiamillwork.example")).toBe(
      "Cascadiamillwork",
    );
    expect(companyFromEmail("no-domain")).toBeNull();
  });
});

describe("contact rules", () => {
  it("normalizes a phone and derives a company, with an entry for each", () => {
    const { record, changes } = applyRules("contact", {
      phone: "(510) 555-0142",
      email: "dana@brightline-retail.example",
      company: null,
    });

    expect(record).toMatchObject({
      phone: "+15105550142",
      company: "Brightline Retail",
    });
    expect(changes).toEqual([
      {
        rule: "phone-e164",
        field: "phone",
        from: "(510) 555-0142",
        to: "+15105550142",
      },
      {
        rule: "company-from-email",
        field: "company",
        from: null,
        to: "Brightline Retail",
      },
    ]);
  });

  it("writes nothing for a rule that changes nothing", () => {
    const { changes } = applyRules("contact", {
      phone: "+15105550142",
      email: "dana@brightline-retail.example",
      company: "Brightline Retail Inc.",
    });

    expect(changes).toEqual([]);
  });

  it("leaves a phone too short to read as it was", () => {
    expect(applyRules("contact", { phone: "x 0142" }).changes).toEqual([]);
  });
});

describe("ticket rules", () => {
  it("routes by the title's words, one rule each", () => {
    const team = (title: string) =>
      applyRules("ticket", ticket(title)).record.team;

    expect(team("Invoice INV-4411 paid twice")).toBe("finance");
    expect(team("Return label not received")).toBe("support");
    expect(team("Warehouse aisle 4 lights out")).toBe("operations");
    expect(team("Something else entirely")).toBeNull();
  });

  it("runs in order: the first match routes, and the rest see the team set", () => {
    // A refund (finance) for a delivery (operations): finance comes first.
    const { record, changes } = applyRules(
      "ticket",
      ticket("Refund for a missed delivery"),
    );

    expect(record.team).toBe("finance");
    expect(changes).toEqual([
      { rule: "route-finance", field: "team", from: null, to: "finance" },
    ]);
  });

  it("routes by a label naming a team before the title's words", () => {
    const { record, changes } = applyRules("ticket", {
      ...ticket("Invoice sent to the wrong address"),
      labels: ["urgent", "Support"],
    });

    expect(record.team).toBe("support");
    expect(changes).toEqual([
      { rule: "label-support", field: "team", from: null, to: "support" },
    ]);
  });

  it("leaves a routed ticket alone", () => {
    const { record, changes } = applyRules(
      "ticket",
      ticket("Invoice sent to the wrong address", "support"),
    );

    expect(record.team).toBe("support");
    expect(changes).toEqual([]);
  });

  it("sends a duplicate charge to finance, even from another team", () => {
    const { record, changes } = applyRules(
      "ticket",
      ticket("Invoice paid twice", "support"),
    );

    expect(record.team).toBe("finance");
    expect(changes).toEqual([
      {
        rule: "finance-duplicate-charge",
        field: "team",
        from: "support",
        to: "finance",
      },
    ]);
  });

  it("reads the title, not the body", () => {
    const { record } = applyRules("ticket", {
      ...ticket("Badge printer down"),
      body: "The invoice for the toner is attached.",
    });

    expect(record.team).toBe("operations");
  });
});

describe("invoice rules", () => {
  it("flags a USD total over 5,000 for a person, and changes no field", () => {
    const over = applyRules("invoice", { currency: "USD", total: 5000.01 });

    expect(over.flags).toEqual(["total"]);
    expect(over.changes).toEqual([]);
    expect(
      applyRules("invoice", { currency: "USD", total: 5000 }).flags,
    ).toEqual([]);
    expect(
      applyRules("invoice", { currency: "EUR", total: 9000 }).flags,
    ).toEqual([]);
  });
});
