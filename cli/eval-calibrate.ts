// pnpm eval:calibrate [--collect n]: measures how far to trust the judge.
// With --collect, the chat answers n golden cases on its production route,
// taking the kinds in turn, and writes the replies to
// content/eval/labels.json with an empty `human` score for a person to fill
// in. Without it, the judge scores the same replies against their criteria,
// never seeing the person's scores, and the command prints each pair, then
// "Agreement k of n" (within 0.25) and the judge's average offset. Both are
// paid, on the API key, and traced under the tenant eval.

import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

import type { Label } from "@/lib/eval";

const FILE = join(process.cwd(), "content/eval/labels.json");
const USAGE = "Usage: pnpm eval:calibrate [--collect n]";

function argsOf(argv: string[]) {
  const { values } = parseArgs({
    args: argv,
    allowPositionals: false,
    options: { collect: { type: "string" } },
  });
  if (values.collect === undefined) return { collect: undefined };
  const collect = Number(values.collect);
  if (!Number.isInteger(collect) || collect < 1 || collect > 50) {
    throw new Error("--collect takes a whole number from 1 to 50.");
  }
  return { collect };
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

  // Loaded here, not at the top: these modules need the API key at load time.
  const { AGREEMENT, agreement, answer, Golden, inTurn, judge, Labels } =
    await import("@/lib/eval");
  const { promptVersion } = await import("@/lib/eval-suite");
  const { modelFor } = await import("@/lib/routing");
  const { withTrace } = await import("@/lib/tracing");

  const golden = Golden.parse(
    JSON.parse(
      await readFile(join(process.cwd(), "content/eval/golden.json"), "utf8"),
    ),
  );
  const existing = await readFile(FILE, "utf8").catch(() => undefined);

  if (args.collect) {
    // Never overwrite a person's work.
    if (existing) {
      const scored = Labels.parse(JSON.parse(existing)).filter(
        (l) => l.human !== null,
      ).length;
      if (scored) {
        throw new Error(
          `content/eval/labels.json already holds ${scored} scores by a person. Move it aside before collecting again.`,
        );
      }
    }
    const prompt = await promptVersion();
    const model = modelFor("chat");
    const labels: Label[] = [];
    for (const c of inTurn(golden, args.collect)) {
      const reply = await withTrace(
        { tenant: "eval", name: "calibrate", prompt: prompt.label },
        () => answer(c, prompt.text, model),
      );
      labels.push({
        case: c.id,
        kind: c.kind,
        question: c.question,
        criteria: c.criteria,
        reply: reply.text,
        human: null,
        note: "",
      });
      console.error(`${labels.length}/${args.collect} ${c.id}`);
    }
    await writeFile(FILE, `${JSON.stringify(labels, null, 2)}\n`);
    console.log(
      `Wrote ${labels.length} replies from ${prompt.label} to content/eval/labels.json. Score each from 0 to 1 in "human", with a "note" where it isn't 1, then run pnpm eval:calibrate.`,
    );
    return;
  }

  if (!existing) {
    throw new Error("No content/eval/labels.json yet. Run --collect first.");
  }
  const labels = Labels.parse(JSON.parse(existing));
  const unscored = labels.filter((l) => l.human === null).map((l) => l.case);
  if (unscored.length) {
    throw new Error(`Not scored by a person yet: ${unscored.join(", ")}.`);
  }
  const byId = new Map(golden.map((c) => [c.id, c]));
  const judgeModel = modelFor("judge");
  const pairs = [];
  console.log("| case | kind | person | judge | judge's reason |");
  console.log("| --- | --- | ---: | ---: | --- |");
  for (const label of labels) {
    const c = byId.get(label.case);
    if (!c) throw new Error(`No golden case ${label.case}.`);
    // The judge sees the reply and the case, never the person's score.
    const verdict = await withTrace({ tenant: "eval", name: "judge" }, () =>
      judge(c, { text: label.reply, tools: [] }, judgeModel),
    );
    const human = label.human!;
    pairs.push({ human, judge: verdict.score });
    const flag = Math.abs(verdict.score - human) > AGREEMENT ? " **" : "";
    console.log(
      `| ${label.case} | ${label.kind} | ${human.toFixed(2)} | ${verdict.score.toFixed(2)}${flag} | ${verdict.reason.replace(/\s+/g, " ").replace(/\|/g, "\\|")} |`,
    );
  }
  const { agree, n, offset } = agreement(pairs);
  console.log(
    `\nAgreement ${agree} of ${n} (judge within ${AGREEMENT} of the person). Average offset ${offset >= 0 ? "+" : ""}${offset.toFixed(2)} (judge minus person).`,
  );
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
