// pnpm browse --start <url> "<task>" [--steps n]: drives a headless browser
// from screenshots until the task is done, printing each action and why.
// Every step is a Haiku call with an image on the API key, so it is paid.

import { parseArgs } from "node:util";

import { browse, formatStep, MAX_STEPS } from "@/lib/browse";
import { chromeBrowser } from "@/lib/browser-agent";
import { modelFor } from "@/lib/routing";

const MODEL = modelFor("read").modelId;
const USAGE = 'Usage: pnpm browse --start <url> "<task>" [--steps n]';

// Checked before any browser is looked for, so a bad URL fails here rather
// than as "No browser found" or a bare "Invalid URL".
function isWebUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

// A function, not top-level await: tsx compiles this file to CommonJS.
async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      start: { type: "string" },
      steps: { type: "string" },
      help: { type: "boolean" },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }
  const goal = positionals.join(" ").trim();
  if (!values.start || !goal) throw new Error(USAGE);
  if (!isWebUrl(values.start)) {
    throw new Error("--start must be an http or https URL.");
  }
  const maxSteps =
    values.steps === undefined ? MAX_STEPS : Number(values.steps);
  if (!Number.isInteger(maxSteps) || maxSteps < 1) {
    throw new Error("--steps must be a whole number of 1 or more.");
  }

  const browser = await chromeBrowser(values.start, {
    trusted: true,
    onBlocked: (url) => console.error(`  (blocked ${url})`),
  });
  try {
    const result = await browse(goal, values.start, modelFor("read"), browser, {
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
