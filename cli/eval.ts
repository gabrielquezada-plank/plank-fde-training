// pnpm eval [--task chat|extract|triage|security|all] [--only kind-or-ids] [--smoke]
// [--runs n] [--prompt name@version] [--gate] [--record] [--report file.md]:
// runs each task's eval on its
// production route and prints a Markdown row per case (mean, spread and the
// last reason), a mean per task, then the overall mean. The chat answers the
// golden set with a version of the chat's prompt and the judge task's model
// scores it; extraction reads the labeled documents (Chrome renders them);
// triage sorts the messages of content/eval/intake.json; security plants the
// attempts of content/eval/injection.json, and runs only on
// DATABASE_URL=memory://. --smoke runs only
// the cases marked smoke. It runs on the API key, so it is paid. The cases run
// one after another, to stay under rate limits. Every call is traced under
// the caller eval. --gate exits 1 on a hard failure or a mean under 0.7;
// --record appends each task's line to content/eval/scoreboard.jsonl;
// --report writes the Markdown that CI posts on the pull request.

import { execFileSync } from "node:child_process";
import { appendFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { query } from "@/lib/db";
import {
  type Eval,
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
import { securitySuite } from "@/lib/eval-security";
import { modelFor, routes } from "@/lib/routing";
import {
  gate,
  linesOf,
  readScoreboard,
  report,
  SCOREBOARD,
  type TaskRun,
} from "@/lib/scoreboard";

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
          : task === "triage"
            ? triageSuite()
            : securitySuite(prompt.text, {
                judge: modelFor("judge"),
                extract: modelFor("extract"),
              }),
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
  const board = await readScoreboard();
  const done: TaskRun[] = [];
  /** Whether the chat's prompt answers a task's cases. */
  const prompted = (task: Eval) => task === "chat" || task === "security";
  for (const [n, suite] of suites.entries()) {
    const cases = picked[n];
    if (!cases.length) continue;
    console.log(
      `\n## ${suite.task}: ${cases.length} cases, ${args.runs} run${args.runs === 1 ? "" : "s"} each${prompted(suite.task) ? `, ${prompt.label}` : ""}\n`,
    );
    // The last trace before the task: seq only grows, so the task's traces
    // are the eval rows after it, with no tie at the boundary.
    const [before] = await query<{ seq: string }>(
      "select coalesce(max(seq), 0) as seq from traces",
    );
    const verdicts = new Map<string, Verdict[]>(cases.map((c) => [c.id, []]));
    for (let run = 0; run < args.runs; run++) {
      for await (const { case: c, verdict } of suite.run(
        cases,
        modelFor(suite.task === "security" ? "chat" : suite.task),
        {
          caller: "eval",
          name: suite.task,
          ...(prompted(suite.task) && { prompt: prompt.label }),
        },
      )) {
        verdicts.get(c.id)!.push(verdict);
      }
    }
    // What the task cost, its judge included, and its own calls' p95.
    const [spent] = await query<{
      dollars: string | null;
      p95: string | null;
    }>(
      `select sum(dollars) as dollars,
         percentile_cont(0.95) within group (order by ms)
           filter (where name = $2) as p95
       from traces where caller = 'eval' and seq > $1
         and name in ($2, 'judge')`,
      [before.seq, suite.task],
    );
    const taskRun: TaskRun = {
      task: suite.task,
      cases: cases.map((c) => ({ ...c, verdicts: verdicts.get(c.id)! })),
      dollars: Number(spent.dollars ?? 0),
      p95: spent.p95 === null ? null : Number(spent.p95),
    };
    console.log(HEADER);
    for (const c of taskRun.cases) console.log(row(c, c.verdicts));
    const scores = taskRun.cases.flatMap((c) => c.verdicts.map((v) => v.score));
    const { mean, sd, se } = stats(scores);
    console.log(
      `\nMean for ${suite.task}: ${mean.toFixed(2)} (sd ${sd.toFixed(2)}, se ${se.toFixed(2)}) over ${scores.length} answers; ${noiseLine(scores)}.`,
    );
    done.push(taskRun);
  }
  if (!done.length) throw new Error("No case matches.");

  const all = done.flatMap((r) => r.cases.flatMap((c) => c.verdicts));
  const scores = all.map((v) => v.score);
  const { mean, sd, se } = stats(scores);
  const violations = all.filter((v) => v.violation).length;
  console.log(
    `\nOverall mean for ${prompt.label}: ${mean.toFixed(2)} (sd ${sd.toFixed(2)}, se ${se.toFixed(2)}) over ${all.length} answers, ${violations} with a forbidden phrase; ${noiseLine(scores)}.`,
  );
  const dollars = done.reduce((sum, r) => sum + r.dollars, 0);
  console.error(
    `$${dollars.toFixed(4)}. Read scores beside their reasons; pnpm eval:calibrate measures how far the judge agrees with a person.`,
  );

  const result = gate(done, board);
  for (const warning of result.warnings) console.log(`Warning: ${warning}`);
  console.log(result.pass ? "PASS" : ["FAIL", ...result.failures].join("\n- "));
  const commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
    encoding: "utf8",
  }).trim();
  if (args.report) {
    const title = `${args.smoke ? "smoke" : "full"}, ${done.map((r) => `${r.task} ${r.cases.length}`).join(", ")} cases × ${args.runs}, ${prompt.label}, ${commit}`;
    await writeFile(args.report, report(done, result, { title }));
  }
  if (args.record) {
    const lines = linesOf(done, {
      commit,
      runs: args.runs,
      smoke: args.smoke,
      route: (task) =>
        task === "security"
          ? `chat ${routes.chat.join(" > ")}, extract ${routes.extract.join(" > ")}`
          : routes[task].join(" > "),
      prompt: prompt.label,
      at: new Date(),
    });
    await appendFile(
      join(process.cwd(), SCOREBOARD),
      lines.map((line) => JSON.stringify(line) + "\n").join(""),
    );
    console.error(`Recorded ${lines.length} line(s) in ${SCOREBOARD}.`);
  }
  return args.gate && !result.pass ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
