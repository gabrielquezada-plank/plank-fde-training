// The rules language: one grammar for a person's line and a model's. The
// grammar checks the form (a typo fails with its line and column); the
// schema in rules.ts checks the meaning (unique ids, real teams). The
// semantics build the same rule objects the engine has always run, and
// printRules writes a table back as text that parses to the same table.
// The BNF, with an example of each production, is in docs/config.md.

import * as ohm from "ohm-js";

/** The grammar, in Ohm's notation: the parser's, and what a model is shown. */
export const GRAMMAR = String.raw`
Rules {
  File = Rule*
  Rule = kw<"rule"> ident kw<"on"> kind When Do
  When = kw<"when"> NonemptyListOf<Condition, kwAnd>
  Do = kw<"do"> NonemptyListOf<Action, kwAnd>

  Condition = ident kw<"matches"> string  -- matches
            | ident kw<"missing">         -- missing
            | ident kw<"over"> number     -- over

  Action = kw<"set"> ident string                              -- set
         | kw<"normalize"> ident                               -- normalize
         | kw<"derive"> kw<"company"> kw<"from"> kw<"email">   -- company
         | kw<"flag"> ident                                    -- flag

  kwAnd = kw<"and">
  kind = (kw<"ticket"> | kw<"contact"> | kw<"invoice">)

  kw<word> = word ~identPart
  keyword = ("rule" | "on" | "when" | "do" | "and" | "matches" | "missing"
            | "over" | "set" | "normalize" | "derive" | "flag" | "from")
            ~identPart
  ident (a name) = ~keyword lower identPart*
  identPart = lower | digit | "-" | "_"

  string (a quoted string) = "\"" char* "\""
  char = "\\" any  -- escaped
       | ~"\"" ~"\n" any -- plain
  number (a number) = digit+ ("." digit+)?

  space += comment
  comment = "#" (~"\n" any)*
}
`;

const grammar = ohm.grammar(GRAMMAR);

type Condition =
  | { field: string; matches: string }
  | { field: string; missing: true }
  | { field: string; over: number };
type Action =
  | { set: Record<string, string> }
  | { normalizePhone: string }
  | { companyFromEmail: true }
  | { flag: string };

/** A rule as the engine runs it, before rules.ts checks its meaning. */
export type ParsedRule = {
  id: string;
  on: string;
  when: Condition[];
  do: Action[];
};

// Ohm checks each action's arity against its production, so a node an action
// doesn't use stays as a parameter.
/* eslint-disable @typescript-eslint/no-unused-vars */
const semantics = grammar.createSemantics().addOperation<unknown>("build", {
  File: (rules) => rules.children.map((r) => r.build()),
  Rule: (_rule, id, _on, kind, when, act) => ({
    id: id.sourceString,
    on: kind.sourceString,
    when: when.build(),
    do: act.build(),
  }),
  When: (_when, list) => list.asIteration().children.map((c) => c.build()),
  Do: (_do, list) => list.asIteration().children.map((a) => a.build()),
  Condition_matches: (field, _m, pattern) => ({
    field: field.sourceString,
    matches: pattern.build(),
  }),
  Condition_missing: (field, _m) => ({
    field: field.sourceString,
    missing: true,
  }),
  Condition_over: (field, _o, n) => ({
    field: field.sourceString,
    over: Number(n.sourceString),
  }),
  Action_set: (_set, field, value) => ({
    set: { [field.sourceString]: value.build() },
  }),
  Action_normalize: (_normalize, field) => ({
    normalizePhone: field.sourceString,
  }),
  Action_company: (_derive, _company, _from, _email) => ({
    companyFromEmail: true,
  }),
  Action_flag: (_flag, field) => ({ flag: field.sourceString }),
  string: (_open, chars, _close) =>
    chars.children.map((c) => c.build()).join(""),
  // \" and \\ are a quote and a backslash; any other escape keeps its
  // backslash, so "\d" is the pattern \d.
  char_escaped: (_slash, c) =>
    c.sourceString === '"' || c.sourceString === "\\"
      ? c.sourceString
      : `\\${c.sourceString}`,
  char_plain: (c) => c.sourceString,
});
/* eslint-enable @typescript-eslint/no-unused-vars */

/**
 * Parses a rules file into rule objects. A text that doesn't match the
 * grammar throws with the file's name, the line and the column.
 */
export function parseRules(text: string, file = "rules"): ParsedRule[] {
  const match = grammar.match(text);
  if (match.failed()) throw new Error(`${file}: ${match.message}`);
  return semantics(match).build();
}

/**
 * A string as the language quotes it. A quote is escaped, and a backslash
 * only where it must be (before a quote, a backslash or the closing quote),
 * so a pattern prints as written: \b stays \b, and parses back the same.
 */
const quote = (text: string) =>
  `"${text.replace(/\\(?=[\\"]|$)/g, "\\\\").replace(/"/g, '\\"')}"`;

function printCondition(c: Condition): string {
  if ("matches" in c) return `${c.field} matches ${quote(c.matches)}`;
  if ("missing" in c) return `${c.field} missing`;
  return `${c.field} over ${c.over}`;
}

function printAction(a: Action): string[] {
  if ("set" in a)
    return Object.entries(a.set).map(([k, v]) => `set ${k} ${quote(v)}`);
  if ("normalizePhone" in a) return [`normalize ${a.normalizePhone}`];
  if ("companyFromEmail" in a) return ["derive company from email"];
  return [`flag ${a.flag}`];
}

/**
 * A table written as the language, one rule to a block. What it prints
 * parses back to the same table (a set of several fields prints as one set
 * per field).
 */
export function printRules(rules: readonly ParsedRule[]): string {
  return rules
    .map((rule) =>
      [
        `rule ${rule.id} on ${rule.on}`,
        `  when ${rule.when.map(printCondition).join(" and ")}`,
        `  do ${rule.do.flatMap(printAction).join(" and ")}`,
      ].join("\n"),
    )
    .join("\n\n")
    .concat(rules.length ? "\n" : "");
}
