// pnpm explain "<question>": answers a customer's question through the reply
// pipeline (researcher, writer, editor) on the Claude Agent SDK, printing the
// trace as it happens and then the reply.

import { parseArgs } from "node:util";

import { asOperator } from "@/lib/caller";
import { explain, type TraceEntry } from "@/lib/explainer";

const DIM = "\x1b[2m";
const RESET = "\x1b[0m";
const USAGE = 'Usage: pnpm explain "<question>" [--model <id>]';

const start = Date.now();
const dim = (text: string) => console.log(`${DIM}${text}${RESET}`);

// The orchestrator's words wait for its next step before they print, so its
// last message, the final answer, shows once, as the result below.
let pending: string | undefined;
const flush = () => {
  if (pending) dim(`· ${pending}`);
  pending = undefined;
};

// A subagent's own tool calls are counted, then shown as one line when the
// orchestrator gets its answer, so the handoffs stay readable.
let omitted = 0;

/** Prints one trace entry: the orchestrator's handoffs and their results. */
function show(entry: TraceEntry) {
  flush();
  if (entry.agent !== "orchestrator") {
    if (entry.event === "call") omitted++;
    return;
  }
  const at = `${((entry.time - start) / 1000).toFixed(1)}s`;
  const target = entry.to ? `agent:${entry.to}` : entry.tool;
  if (entry.event === "call") {
    dim(`${at} orchestrator call ${target} ${entry.input ?? ""}`);
    return;
  }
  if (omitted) {
    dim(`   … ${omitted} ${entry.to ?? "subagent"} tool calls omitted`);
    omitted = 0;
  }
  const size =
    entry.characters === undefined ? "" : ` ${entry.characters} characters`;
  dim(`${at} orchestrator result ${target}${size}`);
}

// A function, not top-level await: tsx compiles this file to CommonJS.
async function main() {
  // Parsing happens here, not at the top of the module, so a bad flag reaches
  // the usage message below instead of a Node stack trace.
  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      options: {
        help: { type: "boolean" },
        // Every agent on one model; Haiku unless another is asked for.
        model: { type: "string", default: "claude-haiku-5-5" },
      },
    });
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    console.error(USAGE);
    process.exit(1);
  }
  const { values, positionals } = parsed;
  if (values.help) {
    console.log(USAGE);
    return;
  }
  const question = positionals.join(" ").trim();
  if (!question) {
    console.error(USAGE);
    process.exit(1);
  }

  dim(`$ pnpm explain ${JSON.stringify(question)}  (${values.model})`);
  console.log();
  const result = await explain(
    question,
    {
      trace: show,
      text: (text) => {
        flush();
        pending = text.trim();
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
  console.log();
  dim(
    `${result.trace.length} traced events, ${result.turns} turns, $${result.cost.toFixed(4)} (credential: ${result.credential ?? "unknown"})`,
  );
}

// The tools check the caller's role, and a command works as the operator.
asOperator(main).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
