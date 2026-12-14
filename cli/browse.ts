// pnpm browse --start <url> "<task>" [--steps n]: drives a headless browser
// from screenshots until the task is done, printing each action and why.
// Every step is a Haiku call with an image on the API key, so it is paid.

import { parseArgs } from "node:util";

import { browse, formatStep, MAX_STEPS } from "@/lib/browse";
import { chromeBrowser } from "@/lib/browser-agent";
import { chatModel } from "@/lib/chat";

const MODEL = "claude-haiku-5-5";
const USAGE = 'Usage: pnpm browse --start <url> "<task>" [--steps n]';

// A function, not top-level await: tsx compiles this file to CommonJS.
async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      start: { type: "string" },
      steps: { type: "string" },
    },
  });
  const goal = positionals.join(" ").trim();
  if (!values.start || !goal) throw new Error(USAGE);
  const maxSteps =
    values.steps === undefined ? MAX_STEPS : Number(values.steps);
  if (!Number.isInteger(maxSteps) || maxSteps < 1) {
    throw new Error("--steps must be a whole number of 1 or more.");
  }

  const browser = await chromeBrowser(values.start, {
    onBlocked: (url) => console.error(`  (blocked ${url})`),
  });
  try {
    const result = await browse(goal, values.start, chatModel(MODEL), browser, {
      maxSteps,
      on: { step: (step, i) => console.log(formatStep(step, i)) },
    });
    const { outcome } = result;
    console.log(
      outcome.status === "done"
        ? `\nDone: ${outcome.result}`
        : outcome.status === "gave_up"
          ? `\nGave up: ${outcome.reason}`
          : `\n${outcome.reason}`,
    );
    console.error(
      `${result.steps.length} step${result.steps.length === 1 ? "" : "s"} on ${MODEL}: ${result.usage.inputTokens} in, ${result.usage.outputTokens} out, ${result.cost === undefined ? "price unknown" : `$${result.cost.toFixed(4)}`}.`,
    );
  } finally {
    await browser.close();
  }
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
