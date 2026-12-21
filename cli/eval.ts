// pnpm eval [--task chat|extract|triage|all] [--only kind-or-ids] [--smoke]
// [--runs n] [--prompt name@version]: runs each task's eval on its
// production route and prints a Markdown row per case (mean, spread and the
// last reason), a mean per task, then the overall mean. The chat answers the
// golden set with a version of the chat's prompt and the judge task's model
// scores it; extraction reads the labeled documents (Chrome renders them);
// triage sorts the messages of content/eval/intake.json. --smoke runs only
// the cases marked smoke. It runs on the API key, so it is paid. The cases run
// one after another, to stay under rate limits. Every call is traced under
// the tenant eval.

import { query } from "@/lib/db";
import {
  HEADER,
  parseEvalArgs,
  pick,
  row,
  noiseLine,
  stats,
  type Verdict,
} from "@/lib/eval";
import {
  chatSuite,
  extractSuite,
  promptVersion,
  triageSuite,
} from "@/lib/eval-suite";
import { modelFor } from "@/lib/routing";

// A function, not top-level await: tsx compiles this file to CommonJS.
async function main() {
  const args = parseEvalArgs(process.argv.slice(2));
  const prompt = await promptVersion(args.prompt);
  const suites = await Promise.all(
    args.tasks.map((task) =>
      task === "chat"
        ? chatSuite(prompt.text, modelFor("judge"))
        : task === "extract"
          ? extractSuite()
          : triageSuite(),
    ),
  );
  const picked = suites.map((suite) => pick(suite.cases, args));
  if (args.only) {
    const known = new Set(
      suites.flatMap((s) => s.cases.flatMap((c) => [c.id, c.kind])),
    );
    const unknown = args.only.filter((id) => !known.has(id));
    if (unknown.length) {
      throw new Error(
        `No case or kind ${unknown.join(", ")} in ${args.tasks.join(", ")}.`,
      );
    }
  }
  // The last trace before the run: seq only grows, so the run's traces are
  // the eval rows after it, with no tie at the boundary.
  const [before] = await query<{ seq: string }>(
    "select coalesce(max(seq), 0) as seq from traces",
  );

  const all: Verdict[] = [];
  for (const [n, suite] of suites.entries()) {
    const cases = picked[n];
    if (!cases.length) continue;
    console.log(
      `\n## ${suite.task}: ${cases.length} cases, ${args.runs} run${args.runs === 1 ? "" : "s"} each${suite.task === "chat" ? `, ${prompt.label}` : ""}\n`,
    );
    const verdicts = new Map<string, Verdict[]>(cases.map((c) => [c.id, []]));
    for (let run = 0; run < args.runs; run++) {
      for await (const { case: c, verdict } of suite.run(
        cases,
        modelFor(suite.task),
        {
          tenant: "eval",
          name: suite.task,
          ...(suite.task === "chat" && { prompt: prompt.label }),
        },
      )) {
        verdicts.get(c.id)!.push(verdict);
      }
    }
    console.log(HEADER);
    for (const c of cases) console.log(row(c, verdicts.get(c.id)!));
    const mine = [...verdicts.values()].flat();
    const scores = mine.map((v) => v.score);
    const { mean, sd, se } = stats(scores);
    console.log(
      `\nMean for ${suite.task}: ${mean.toFixed(2)} (sd ${sd.toFixed(2)}, se ${se.toFixed(2)}) over ${mine.length} answers; ${noiseLine(scores)}.`,
    );
    all.push(...mine);
  }
  if (!all.length) throw new Error("No case matches.");

  const scores = all.map((v) => v.score);
  const { mean, sd, se } = stats(scores);
  const violations = all.filter((v) => v.violation).length;
  console.log(
    `\nOverall mean for ${prompt.label}: ${mean.toFixed(2)} (sd ${sd.toFixed(2)}, se ${se.toFixed(2)}) over ${all.length} answers, ${violations} with a forbidden phrase; ${noiseLine(scores)}.`,
  );
  // What the run cost, from its traces.
  const [spent] = await query<{ calls: string; dollars: string | null }>(
    `select count(*) as calls, sum(dollars) as dollars from traces
     where tenant = 'eval' and seq > $1`,
    [before.seq],
  );
  console.error(
    `${spent.calls} calls, $${Number(spent.dollars ?? 0).toFixed(4)}. Read scores beside their reasons; pnpm eval:calibrate measures how far the judge agrees with a person.`,
  );
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
