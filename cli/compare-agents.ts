// pnpm compare:agents: does the analyst's delegation earn its cost? Runs the
// golden set's knowledge cases through the analyst with its 2 specialists
// and through one agent holding the same tools, on the production routes,
// has the judge score each report against the case's criteria, and prints
// score, dollars and seconds per question, the means, and the smallest
// difference that isn't noise. It runs on the API key, so it is paid; every
// call is traced under the tenant compare-agents. A one-off: it is deleted
// with the design it rules out, and its table kept in docs/architecture.md.

import { readFile } from "node:fs/promises";
import { join } from "node:path";

type Run = { score: number; dollars: number; seconds: number; reason: string };

// A function, not top-level await: tsx compiles this file to CommonJS.
async function main() {
  // Loaded here: these modules need the API key at load time.
  const { detectable, Golden, judge, stats } = await import("@/lib/eval");
  const { investigate, investigateAlone } = await import("@/lib/investigate");
  const { modelFor } = await import("@/lib/routing");
  const { withTrace } = await import("@/lib/tracing");

  const cases = Golden.parse(
    JSON.parse(
      await readFile(join(process.cwd(), "content/eval/golden.json"), "utf8"),
    ),
  ).filter((c) => c.kind === "knowledge");
  const research = modelFor("research");
  const read = modelFor("read");
  const judgeModel = modelFor("judge");

  const designs = {
    delegated: (q: string) =>
      investigate(q, { analyst: research, specialist: read }),
    "one agent": (q: string) => investigateAlone(q, research),
  };
  const runs: Record<keyof typeof designs, Run[]> = {
    delegated: [],
    "one agent": [],
  };

  console.log(
    `${cases.length} knowledge cases; analyst ${research.modelId}, specialists ${read.modelId}, one agent ${research.modelId}, judge ${judgeModel.modelId}.\n`,
  );
  console.log("| Case | Delegated | $ | s | One agent | $ | s |");
  console.log("| ---- | --------: | -: | -: | --------: | -: | -: |");
  for (const golden of cases) {
    const row: string[] = [golden.id];
    for (const [design, run] of Object.entries(designs) as [
      keyof typeof designs,
      (q: string) => ReturnType<typeof investigate>,
    ][]) {
      const started = Date.now();
      const result = await withTrace(
        { tenant: "compare-agents", name: design },
        () => run(golden.question),
      );
      const seconds = (Date.now() - started) / 1000;
      const verdict = await withTrace(
        { tenant: "compare-agents", name: "judge" },
        () => judge(golden, { text: result.report, tools: [] }, judgeModel),
      );
      runs[design].push({
        score: verdict.score,
        dollars: result.total,
        seconds,
        reason: verdict.reason,
      });
      row.push(
        verdict.score.toFixed(2),
        result.total.toFixed(4),
        seconds.toFixed(0),
      );
    }
    console.log(`| ${row.join(" | ")} |`);
  }

  console.log("\n| Design | Score | SD | $ per question | s per question |");
  console.log("| ------ | ----: | -: | -------------: | -------------: |");
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  for (const [design, list] of Object.entries(runs)) {
    const s = stats(list.map((r) => r.score));
    console.log(
      `| ${design} | ${s.mean.toFixed(2)} | ${s.sd.toFixed(2)} | ${mean(list.map((r) => r.dollars)).toFixed(4)} | ${mean(list.map((r) => r.seconds)).toFixed(1)} |`,
    );
  }
  const pooled = stats([
    ...runs.delegated.map((r) => r.score),
    ...runs["one agent"].map((r) => r.score),
  ]).sd;
  const paired = stats(
    runs["one agent"].map((r, i) => r.score - runs.delegated[i].score),
  );
  console.log(
    `\nOne agent minus delegated: ${paired.mean.toFixed(2)} on the same ${cases.length} questions (paired se ${paired.se.toFixed(2)}). A difference under ${detectable(pooled, cases.length).toFixed(2)} is noise at this size.`,
  );
  for (const [design, list] of Object.entries(runs)) {
    const low = list
      .map((r, i) => ({ ...r, id: cases[i].id }))
      .filter((r) => r.score < 0.7);
    for (const r of low)
      console.log(`- ${design}, ${r.id} (${r.score.toFixed(2)}): ${r.reason}`);
  }
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
