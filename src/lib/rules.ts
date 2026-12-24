import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { z } from "zod";

import { customer, CUSTOMERS_DIR } from "@/lib/customer";
import { CUSTOMER } from "@/lib/env";
import { parseRules } from "@/lib/rule-language";

/**
 * The rules that clean a record before the model reads it, as data: an
 * ordered table in the rules language (content/rules.rules, then the
 * customer's), run in sequence, so each rule sees
 * the record as the rules before it left it. Anything with a right answer
 * (a phone's form, a company from a domain, a team from a label or a title's
 * words, a threshold) is a rule; the model is for what needs judgment. The file is
 * checked when this module loads, so a wrong table fails at start.
 */

/** What a rule runs on. */
export const ON = ["ticket", "contact", "invoice"] as const;
export type On = (typeof ON)[number];

const Condition = z.union([
  z.strictObject({ field: z.string(), matches: z.string() }),
  z.strictObject({ field: z.string(), missing: z.literal(true) }),
  z.strictObject({ field: z.string(), over: z.number() }),
]);
type Condition = z.infer<typeof Condition>;

const Action = z.union([
  z.strictObject({ set: z.record(z.string(), z.string()) }),
  z.strictObject({ normalizePhone: z.string() }),
  z.strictObject({ companyFromEmail: z.literal(true) }),
  z.strictObject({ flag: z.string() }),
]);
type Action = z.infer<typeof Action>;

const Rule = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]+$/, "A rule id is lowercase, digits and -."),
  on: z.enum(ON),
  when: z.array(Condition).min(1),
  do: z.array(Action).min(1),
});

const teams = customer.teams.map((t) => t.id);

export const Rules = z
  .strictObject({ rules: z.array(Rule) })
  .superRefine(({ rules }, ctx) => {
    const seen = new Set<string>();
    rules.forEach((rule, i) => {
      if (seen.has(rule.id))
        ctx.addIssue({
          code: "custom",
          path: ["rules", i, "id"],
          message: `Rule "${rule.id}" appears twice.`,
        });
      seen.add(rule.id);
      for (const condition of rule.when) {
        if ("matches" in condition) {
          try {
            new RegExp(condition.matches);
          } catch {
            ctx.addIssue({
              code: "custom",
              path: ["rules", i, "when"],
              message: `Rule "${rule.id}" has a pattern that isn't valid.`,
            });
          }
        }
      }
      for (const action of rule.do) {
        const team = "set" in action ? action.set.team : undefined;
        if (team !== undefined && !teams.includes(team))
          ctx.addIssue({
            code: "custom",
            path: ["rules", i, "do"],
            message: `Rule "${rule.id}" sets team "${team}", which is no team; the teams are ${teams.join(", ")}.`,
          });
      }
    });
  });
export type Rules = z.infer<typeof Rules>;
/** One checked rule, as the engine runs it. */
export type Rule = Rules["rules"][number];

/**
 * The table WorkBot runs: the product's rules (content/rules.rules), which
 * name no team, then the customer's, beside its file
 * (content/customers/<id>.rules, optional). The grammar checks each file's
 * form, with the line and column of a typo; this schema checks the meaning
 * of the whole table, so an id used in both, or a team the customer lacks,
 * stops the app at start.
 */
export function loadRules(productFile: unknown, customerFile?: unknown) {
  const own = Rules.parse({ rules: productFile }).rules;
  const named = own.find((rule) =>
    rule.do.some((action) => "set" in action && action.set.team !== undefined),
  );
  if (named)
    throw new Error(
      `content/rules.rules: rule "${named.id}" sets a team. The product's rules name no team; put it in the customer's rules, beside its file.`,
    );
  const theirs =
    customerFile === undefined
      ? []
      : Rules.parse({ rules: customerFile }).rules;
  return Rules.parse({ rules: [...own, ...theirs] }).rules;
}

const PRODUCT_RULES = path.join(process.cwd(), "content", "rules.rules");
const customerRules = path.join(CUSTOMERS_DIR, `${CUSTOMER}.rules`);

export const RULES = loadRules(
  parseRules(readFileSync(PRODUCT_RULES, "utf8"), "content/rules.rules"),
  existsSync(customerRules)
    ? parseRules(
        readFileSync(customerRules, "utf8"),
        `content/customers/${CUSTOMER}.rules`,
      )
    : undefined,
);

/** What one rule changed on a record, kept with the record. */
export type Change = {
  rule: string;
  field: string;
  from: unknown;
  to: unknown;
};

/** A value is missing when it is null, undefined or an empty string. */
const missing = (value: unknown) =>
  value === null || value === undefined || value === "";

function holds(condition: Condition, record: Record<string, unknown>) {
  const value = record[condition.field];
  if ("missing" in condition) return missing(value);
  if ("over" in condition)
    return typeof value === "number" && value > condition.over;
  // A list, such as a ticket's labels, matches when one of its items does.
  const values = Array.isArray(value) ? value : [value];
  const pattern = new RegExp(condition.matches, "i");
  return values.some((v) => typeof v === "string" && pattern.test(v));
}

/**
 * A phone in E.164, or null when it has fewer than 7 digits: 10 digits are
 * North American (+1), 11 starting with 1 already carry it, and any other
 * count of 7 or more is taken as including its country code.
 */
export function e164(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 7) return null;
  if (digits.length === 10) return `+1${digits}`;
  return `+${digits}`;
}

/**
 * A company from an email's domain, as a label: brightline-retail.example
 * reads as Brightline Retail. A domain run together stays one word.
 */
export function companyFromEmail(email: string): string | null {
  const domain = email.split("@")[1]?.toLowerCase();
  const name = domain?.split(".")[0];
  if (!name) return null;
  return name
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(" ");
}

/** The field and value an action would write, or null for nothing. */
function effect(
  action: Action,
  record: Record<string, unknown>,
): Record<string, unknown> | null {
  if ("set" in action) return action.set;
  if ("normalizePhone" in action) {
    const value = record[action.normalizePhone];
    const phone = typeof value === "string" ? e164(value) : null;
    return phone ? { [action.normalizePhone]: phone } : null;
  }
  if ("companyFromEmail" in action) {
    const email = record.email;
    const company = typeof email === "string" ? companyFromEmail(email) : null;
    return company ? { company } : null;
  }
  // A flag changes no field: it names one for a person to check.
  return null;
}

/**
 * Runs the table's rules for one kind of record, in order. Returns the
 * record as the rules left it, the changes they made (a rule that changes
 * nothing writes nothing), and the fields they flagged for a person.
 */
export function applyRules<T extends object>(
  on: On,
  input: T,
  rules = RULES,
): { record: T; changes: Change[]; flags: string[] } {
  let record = { ...input } as Record<string, unknown>;
  const changes: Change[] = [];
  const flags: string[] = [];
  for (const rule of rules) {
    if (rule.on !== on || !rule.when.every((c) => holds(c, record))) continue;
    for (const action of rule.do) {
      if ("flag" in action) {
        if (!flags.includes(action.flag)) flags.push(action.flag);
        continue;
      }
      for (const [field, to] of Object.entries(effect(action, record) ?? {})) {
        const from = record[field] ?? null;
        if (from === to) continue;
        changes.push({ rule: rule.id, field, from, to });
        record = { ...record, [field]: to };
      }
    }
  }
  return { record: record as T, changes, flags };
}
