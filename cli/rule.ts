// pnpm rule "<what the rule should do>" [--approve] [--provider name]: the
// model proposes one rule in the rules language, the parser and the schema
// check it, and a dry run on the stored records shows what it would change.
// Only --approve writes it, to the customer's rules file; the next start
// applies it. claude-cli (the subscription) is the default; --provider
// anthropic runs the generate task's model on the API key, a paid call.

import { parseArgs } from "node:util";

import {
  approve,
  ASKS,
  CUSTOMER_RULES,
  dryRun,
  formatChange,
  proposeRule,
  samples,
} from "@/lib/rule-proposal";

const USAGE = `Usage: pnpm rule "<what the rule should do>" [--approve] [--provider claude-cli|anthropic]`;

// A function, not top-level await: tsx compiles this file to CommonJS.
async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      approve: { type: "boolean", default: false },
      provider: { type: "string", default: "claude-cli" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return console.log(USAGE);
  const request = positionals.join(" ").trim();
  if (!request) throw new Error(USAGE);
  const ask = ASKS[values.provider];
  if (!ask) throw new Error(`Unknown provider: ${values.provider}.\n${USAGE}`);

  const { rule, line } = await proposeRule(request, ask);
  console.log(`${line}\n`);

  const changes = dryRun(rule, await samples(rule.on));
  console.log(`Would change ${changes.length} ${rule.on}(s):`);
  for (const { ref, changes: list, flags } of changes) {
    for (const change of list) console.log(`  ${formatChange(ref, change)}`);
    for (const flag of flags) console.log(`  ${ref}: flags ${flag}`);
  }

  if (!values.approve) {
    console.log(`\nNothing written. Add --approve to append it.`);
    return;
  }
  approve(rule);
  console.log(
    `\nAppended to ${CUSTOMER_RULES.replace(`${process.cwd()}/`, "")}. The next start applies it.`,
  );
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
