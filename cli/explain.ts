// pnpm explain "<question>": answers a customer's question through the reply
// pipeline (researcher, writer, editor) on the Claude Agent SDK, printing the
// trace as it happens and then the reply.

import { parseArgs } from "node:util";

import { explain, type TraceEntry } from "@/lib/explainer";

const DIM = "\x1b[2m";
const RESET = "\x1b[0m";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    // Every agent on one model; Haiku unless another is asked for.
    model: { type: "string", default: "claude-haiku-5-5" },
  },
});
const question = positionals.join(" ").trim();
if (!question) {
  console.error('Usage: pnpm explain "<question>" [--model <id>]');
  process.exit(1);
}

const start = Date.now();
const seconds = (time: number) => `${((time - start) / 1000).toFixed(1)}s`;

/** One line per trace entry: handoffs to subagents and their tool calls. */
function line(entry: TraceEntry): string {
  const at = seconds(entry.time).padStart(6);
  if (entry.to) {
    return entry.event === "call"
      ? `${at}  ${entry.agent} → ${entry.to}`
      : `${at}  ${entry.to} → ${entry.agent}`;
  }
  return entry.event === "call"
    ? `${at}    ${entry.agent} · ${entry.tool.replace(/^mcp__knowledge__/, "")}`
    : "";
}

// A function, not top-level await: tsx compiles this file to CommonJS.
async function main() {
  console.log(
    `${DIM}Explaining on ${values.model} (Claude Code login)…${RESET}`,
  );
  const result = await explain(
    question,
    {
      trace: (entry) => {
        const text = line(entry);
        if (text) console.log(`${DIM}${text}${RESET}`);
      },
    },
    undefined,
    values.model,
  );

  console.log();
  if (result.error) {
    console.log(`The pipeline stopped: ${result.error}`);
  } else {
    console.log(
      result.approved ? "APPROVED" : "NOT APPROVED (for a person to finish)",
    );
    console.log();
    console.log(result.reply);
  }
  console.log(
    `${DIM}\n(${result.turns} turns, $${result.cost.toFixed(4)} of subscription usage, credential: ${result.credential ?? "unknown"})${RESET}`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
