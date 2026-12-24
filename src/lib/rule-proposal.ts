import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { generateText } from "ai";

import { customer, CUSTOMERS_DIR } from "@/lib/customer";
import { query } from "@/lib/db";
import { Invoice } from "@/lib/document-model";
import { CUSTOMER } from "@/lib/env";
import { providers } from "@/lib/providers";
import {
  GRAMMAR,
  parseRules,
  printRules,
  type ParsedRule,
} from "@/lib/rule-language";
import {
  applyRules,
  loadRules,
  RULES,
  type Change,
  type On,
  type Rule,
} from "@/lib/rules";
import { modelFor } from "@/lib/routing";
import { listContacts, listTickets } from "@/lib/tickets";
import { ticketRef } from "@/lib/unified";

/**
 * Configuration as the agent's workspace: the model proposes one rule in the
 * rules language, the parser and the schema check it, a dry run shows what it
 * would change, and a person approves it into the customer's rules file.
 */

/** One text generation: a system prompt and a request, the reply's text. */
export type Ask = (system: string, prompt: string) => Promise<string>;

/** The subscription's CLI, on its first (smallest) model. */
const cliAsk: Ask = async (system, prompt) => {
  const provider = providers["claude-cli"]();
  let text = "";
  await provider.stream(
    {
      model: provider.models[0].id,
      system,
      messages: [{ role: "user", content: prompt }],
    },
    { text: (delta) => void (text += delta) },
  );
  return text;
};

/** The API key, through the generate task's route. */
const apiAsk: Ask = async (system, prompt) =>
  (await generateText({ model: modelFor("generate"), system, prompt })).text;

/** The ways to ask, by provider name: claude-cli is free, anthropic paid. */
export const ASKS: Record<string, Ask> = {
  "claude-cli": cliAsk,
  anthropic: apiAsk,
};

/** The fields a rule can read on each kind of record. */
export const FIELDS: Record<On, string[]> = {
  ticket: ["title", "body", "state", "assignee", "labels", "team", "source"],
  contact: ["name", "email", "phone", "company", "source"],
  invoice: Object.keys(Invoice.shape),
};

/** The customer's rules file, which approved proposals join. */
export const CUSTOMER_RULES = path.join(CUSTOMERS_DIR, `${CUSTOMER}.rules`);
const PRODUCT_RULES = path.join(process.cwd(), "content", "rules.rules");

function systemPrompt(rules: readonly ParsedRule[]): string {
  return `You write one rule in WorkBot's rules language. A rule cleans a record before a model reads it.

The grammar (Ohm notation; a keyword is a whole word, and a name is lowercase and not a keyword):
${GRAMMAR}

The fields of each kind of record:
${Object.entries(FIELDS)
  .map(([kind, fields]) => `- ${kind}: ${fields.join(", ")}`)
  .join("\n")}

The teams a rule may set (set team "<id>"): ${customer.teams.map((t) => `${t.id} (${t.label})`).join(", ")}.

The rules so far, which run in this order; a new id must not repeat one of theirs:
${printRules(rules)}
Reply with the one rule alone, on one line: no prose, no code fence, no comment.`;
}

/** Every field a rule reads or writes. */
function fieldsOf(rule: Rule): string[] {
  const actions = rule.do.flatMap((a) =>
    "set" in a
      ? Object.keys(a.set)
      : "normalizePhone" in a
        ? [a.normalizePhone]
        : "flag" in a
          ? [a.flag]
          : ["email", "company"],
  );
  return [...new Set([...rule.when.map((c) => c.field), ...actions])];
}

/**
 * The one rule a line holds, checked against the table it would join, or the
 * error that refuses it: the parser's (with its line and column), the
 * schema's (a repeated id, a team the customer lacks, a bad pattern), or a
 * field its kind doesn't have.
 */
function check(
  line: string,
  rules: readonly ParsedRule[],
): { rule: Rule } | { error: string } {
  try {
    const parsed = parseRules(line, "the proposed rule");
    if (parsed.length !== 1)
      return { error: `Expected exactly one rule, got ${parsed.length}.` };
    const rule = loadRules([], [...rules, ...parsed]).at(-1)!;
    const unknown = fieldsOf(rule).filter((f) => !FIELDS[rule.on].includes(f));
    if (unknown.length)
      return {
        error: `Rule "${rule.id}" names ${unknown.join(", ")}, which a ${rule.on} doesn't have. A ${rule.on} has: ${FIELDS[rule.on].join(", ")}.`,
      };
    return { rule };
  } catch (error) {
    return { error: (error as Error).message };
  }
}

/**
 * Asks the model for one rule that does what the request says. A line that
 * fails the check goes back once, with its error; a second failure refuses
 * with both errors. The answer is trimmed, never repaired.
 */
export async function proposeRule(
  request: string,
  ask: Ask,
  rules: readonly ParsedRule[] = RULES,
): Promise<{ rule: Rule; line: string }> {
  const system = systemPrompt(rules);
  const first = (await ask(system, request)).trim();
  let result = check(first, rules);
  if ("rule" in result)
    return { rule: result.rule, line: printRules([result.rule]).trim() };
  const firstError = result.error;
  const second = (
    await ask(
      system,
      `${request}\n\nYour last line was:\n${first}\nIt was refused:\n${firstError}\nReply with a corrected rule, on one line.`,
    )
  ).trim();
  result = check(second, rules);
  if ("rule" in result)
    return { rule: result.rule, line: printRules([result.rule]).trim() };
  throw new Error(
    `The model's rule was refused twice.\nFirst: ${first}\n${firstError}\nSecond: ${second}\n${result.error}`,
  );
}

/** A record as the dry run reads it: a name to show, and its fields. */
export type Sample = { ref: string; record: Record<string, unknown> };

/** Up to 100 stored records of a kind, as the rules already shaped them. */
export async function samples(on: On, limit = 100): Promise<Sample[]> {
  if (on === "ticket")
    return (await listTickets())
      .slice(0, limit)
      .map((t) => ({ ref: `${ticketRef(t)} "${t.title}"`, record: t }));
  if (on === "contact")
    return (await listContacts())
      .slice(0, limit)
      .map((c) => ({ ref: c.key, record: c }));
  const rows = await query<{ name: string; data: Record<string, unknown> }>(
    `select name, data from documents where type = 'invoice'
     order by created_at desc limit $1`,
    [limit],
  );
  return rows.map((row) => ({ ref: row.name, record: row.data }));
}

/** What the rule alone would change or flag on each record. Reads only. */
export function dryRun(
  rule: Rule,
  records: readonly Sample[],
): { ref: string; changes: Change[]; flags: string[] }[] {
  return records
    .map(({ ref, record }) => ({ ref, ...applyRules(rule.on, record, [rule]) }))
    .filter((r) => r.changes.length > 0 || r.flags.length > 0)
    .map(({ ref, changes, flags }) => ({ ref, changes, flags }));
}

/** A change as the CLI prints it: #162: team null → "operations". */
export const formatChange = (ref: string, change: Change) =>
  `${ref}: ${change.field} ${JSON.stringify(change.from)} → ${JSON.stringify(change.to)}`;

/**
 * Appends the rule to the customer's rules file, after checking that the
 * whole file, with the product's rules before it, still loads: a write never
 * leaves a file that stops the app at start. Returns the line written.
 */
export function approve(rule: Rule, file = CUSTOMER_RULES): string {
  let text = "";
  try {
    text = readFileSync(file, "utf8");
  } catch {
    // No customer rules yet: the proposal starts the file.
  }
  const line = printRules([rule]);
  const next = `${text}${text && !text.endsWith("\n") ? "\n" : ""}${text ? "\n" : ""}${line}`;
  loadRules(
    parseRules(readFileSync(PRODUCT_RULES, "utf8"), "content/rules.rules"),
    parseRules(next, path.basename(file)),
  );
  writeFileSync(file, next);
  return line.trim();
}
