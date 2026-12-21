// pnpm eval [--prompt name@version] [--runs n] [--only kind]: answers the
// golden set in content/eval/golden.json with a version of the chat's
// prompt, has the judge task's model judge each answer, and prints a Markdown row
// per case (mean, spread and the last reason), then the overall mean. It
// runs on the API key, so it is paid: each answer is 1 to 3 chat calls plus
// 1 judge call. The cases run one after another, to stay under rate limits.
// Every call is traced under the tenant eval.

import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { query } from "@/lib/db";
import {
  answer,
  Golden,
  HEADER,
  judge,
  parseEvalArgs,
  row,
  stats,
  type Verdict,
} from "@/lib/eval";
import { promptOf, versions } from "@/lib/prompts";
import { modelFor } from "@/lib/routing";
import { PROMPT_NAME, SYSTEM_PROMPT } from "@/lib/system-prompt";
import { withTrace } from "@/lib/tracing";

const FILE = join(process.cwd(), "content/eval/golden.json");

/** The version asked for, or the live version with the most traffic. */
async function versionOf(asked: ReturnType<typeof parseEvalArgs>["prompt"]) {
  const name = asked?.name ?? PROMPT_NAME;
  if (name === PROMPT_NAME) await promptOf(PROMPT_NAME, "eval", SYSTEM_PROMPT);
  const all = await versions(name);
  const chosen = asked
    ? all.find((v) => v.version === asked.version)
    : [...all].sort((a, b) => b.share - a.share || a.version - b.version)[0];
  if (!chosen) {
    throw new Error(
      `No prompt ${name}@${asked?.version}. Versions: ${all.map((v) => v.version).join(", ") || "none"}.`,
    );
  }
  return { label: `${name}@${chosen.version}`, text: chosen.text };
}

// A function, not top-level await: tsx compiles this file to CommonJS.
async function main() {
  const args = parseEvalArgs(process.argv.slice(2));
  const cases = Golden.parse(JSON.parse(await readFile(FILE, "utf8"))).filter(
    (c) => !args.only || c.kind === args.only,
  );
  const prompt = await versionOf(args.prompt);
  // The last trace before the run: seq only grows, so the run's traces are
  // the eval rows after it, with no tie at the boundary.
  const [before] = await query<{ seq: string }>(
    "select coalesce(max(seq), 0) as seq from traces",
  );
  const model = modelFor("chat");
  const judgeModel = modelFor("judge");

  console.log(
    `Evaluating ${prompt.label} on ${cases.length} cases, ${args.runs} run${args.runs === 1 ? "" : "s"} each.\n`,
  );
  console.log(HEADER);
  const all: Verdict[] = [];
  for (const golden of cases) {
    const verdicts: Verdict[] = [];
    for (let run = 0; run < args.runs; run++) {
      const reply = await withTrace(
        { tenant: "eval", name: "eval", prompt: prompt.label },
        () => answer(golden, prompt.text, model),
      );
      verdicts.push(
        await withTrace({ tenant: "eval", name: "judge" }, () =>
          judge(golden, reply, judgeModel),
        ),
      );
    }
    all.push(...verdicts);
    console.log(row(golden, verdicts));
  }

  const { mean, sd } = stats(all.map((v) => v.score));
  const violations = all.filter((v) => v.violation).length;
  console.log(
    `\nOverall mean for ${prompt.label}: ${mean.toFixed(2)} (sd ${sd.toFixed(2)}) over ${all.length} answers, ${violations} with a forbidden phrase.`,
  );
  // What the run cost, from its traces.
  const [spent] = await query<{ calls: string; dollars: string | null }>(
    `select count(*) as calls, sum(dollars) as dollars from traces
     where tenant = 'eval' and seq > $1`,
    [before.seq],
  );
  console.error(
    `${spent.calls} calls, $${Number(spent.dollars ?? 0).toFixed(4)}. The judge isn't calibrated against human scores yet: read scores beside their reasons.`,
  );
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
