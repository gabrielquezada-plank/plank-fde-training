// pnpm routes [--task chat|extract|triage] [--size small|large] [--runs n]:
// runs each task's eval on a model size, reads what it cost and its p95 back
// from the run's traces, and prints one Markdown table of tasks by sizes.
// The 3 suites of lib/eval-suite.ts: the chat answers the golden set and the
// judge scores it, extraction reads the labeled documents, and triage sorts
// the messages of content/eval/intake.json. By default only the small size runs; the large
// rows read "not measured". It runs on the API key, so it is paid, and every
// call is traced under the tenant routes. Any failure fails the run.

import { parseArgs } from "node:util";

import type { RouteCell } from "@/lib/eval";

const USAGE =
  "Usage: pnpm routes [--task chat|extract|triage] [--size small|large] [--runs n]";

function argsOf(argv: string[]) {
  const { values } = parseArgs({
    args: argv,
    allowPositionals: false,
    options: {
      task: { type: "string" },
      size: { type: "string", default: "small" },
      runs: { type: "string", default: "1" },
    },
  });
  const tasks = ["chat", "extract", "triage"] as const;
  const task = tasks.find((t) => t === values.task);
  if (values.task !== undefined && !task) {
    throw new Error(`--task takes ${tasks.join(", ")}.`);
  }
  const size = (["small", "large"] as const).find((s) => s === values.size);
  if (!size) throw new Error("--size takes small or large.");
  const runs = Number(values.runs);
  if (!Number.isInteger(runs) || runs < 1 || runs > 10) {
    throw new Error("--runs takes a whole number from 1 to 10.");
  }
  return { tasks: task ? [task] : [...tasks], size, runs };
}

// A function, not top-level await: tsx compiles this file to CommonJS.
async function main() {
  let args: ReturnType<typeof argsOf>;
  try {
    args = argsOf(process.argv.slice(2).filter((a) => a !== "--"));
  } catch (error) {
    throw new Error(
      `${error instanceof Error ? error.message : error}\n${USAGE}`,
    );
  }

  // Loaded here, not at the top: these modules need the API key at load time,
  // and usage errors must not need it.
  const { query } = await import("@/lib/db");
  const { MEASURED, routeRow, ROUTES_HEADER } = await import("@/lib/eval");
  const { chatSuite, extractSuite, triageSuite } =
    await import("@/lib/eval-suite");
  const { modelFor, modelOf } = await import("@/lib/routing");
  const { SYSTEM_PROMPT } = await import("@/lib/system-prompt");
  const { spend } = await import("@/lib/tracing");

  // The size itself, not its chain: a fallback would hide which size answered.
  const model = modelOf(`anthropic/${args.size}`);
  const suites = {
    chat: () => chatSuite(SYSTEM_PROMPT, modelFor("judge")),
    extract: extractSuite,
    triage: triageSuite,
  };

  /** The scores of one run of a task's eval, every case. */
  async function once(task: (typeof MEASURED)[number], name: string) {
    const suite = await suites[task]();
    const scores = [];
    for await (const { verdict } of suite.run(suite.cases, model, {
      tenant: "routes",
      name,
    })) {
      scores.push(verdict.score);
    }
    return scores;
  }

  const cells: RouteCell[] = [];
  for (const task of MEASURED) {
    for (const size of ["small", "large"] as const) {
      if (size !== args.size || !args.tasks.includes(task)) {
        cells.push({ task, size });
        continue;
      }
      const name = `${task}:${size}`;
      // The database's clock, so the traces compare against the same time.
      const [{ now }] = await query<{ now: Date }>("select now() as now");
      const scores: number[] = [];
      for (let run = 0; run < args.runs; run++) {
        scores.push(...(await once(task, name)));
      }
      const bill = await spend({ tenant: "routes", name }, new Date(now));
      cells.push({
        task,
        size,
        measured: { scores, cases: scores.length, ...bill },
      });
      console.error(`${name}: ${scores.length} cases scored.`);
    }
  }

  console.log(ROUTES_HEADER);
  for (const cell of cells) console.log(routeRow(cell));
  const [total] = await query<{ dollars: string | null }>(
    "select sum(dollars) as dollars from traces where tenant = 'routes'",
  );
  console.error(
    `\nEverything under the tenant routes so far, the judge included: $${Number(total.dollars ?? 0).toFixed(4)}.`,
  );
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
