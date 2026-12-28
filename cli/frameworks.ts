import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";

import { asOperator } from "@/lib/caller";
import { runClaude } from "@/lib/frameworks/claude";
import { checkpointer, runLangGraph } from "@/lib/frameworks/langgraph";
import { runOpenAI } from "@/lib/frameworks/openai";
import {
  comparisonTable,
  type Framework,
  readTopics,
  type ResearchResult,
  type Topic,
} from "@/lib/frameworks/researcher";

/**
 * pnpm frameworks [--only <langgraph|claude|openai>] [--topic <id>] [--thread <id>]
 *
 * Runs the research agent on each framework (or the one --only names) over
 * each topic (or the one --topic names), saves each report under
 * .data/frameworks/, and prints a row per run and the totals per framework.
 * One run also prints its report. Every run calls Claude Haiku: langgraph and
 * openai on the API key, which costs money, and claude on the Claude Code
 * login. A langgraph run on a --thread that stopped midway continues from its
 * last saved node.
 */

const FRAMEWORKS = ["langgraph", "claude", "openai"] as const;
const REPORTS = path.join(process.cwd(), ".data", "frameworks");

// A function, not top-level await: tsx compiles this file to CommonJS.
async function main() {
  const { values } = parseArgs({
    options: {
      only: { type: "string" },
      topic: { type: "string" },
      thread: { type: "string" },
    },
    strict: true,
  });
  const frameworks: Framework[] = values.only
    ? FRAMEWORKS.filter((f) => f === values.only)
    : [...FRAMEWORKS];
  if (frameworks.length === 0) {
    throw new Error(`--only takes ${FRAMEWORKS.join(", ")}.`);
  }
  const all = await readTopics();
  const topics = values.topic ? all.filter((t) => t.id === values.topic) : all;
  if (topics.length === 0) {
    throw new Error(`--topic takes ${all.map((t) => t.id).join(", ")}.`);
  }
  if (
    values.thread &&
    (topics.length > 1 || frameworks.join() !== "langgraph")
  ) {
    throw new Error("--thread needs --only langgraph and a --topic.");
  }

  const store = frameworks.includes("langgraph")
    ? await checkpointer()
    : undefined;
  if (store && !store.durable) {
    console.log(
      "DATABASE_URL isn't a Postgres address, so checkpoints live in memory and a killed run can't be continued.\n",
    );
  }
  const single = frameworks.length * topics.length === 1;

  async function runOne(framework: Framework, topic: Topic) {
    if (framework === "langgraph") {
      const r = await runLangGraph({
        topic,
        thread: values.thread,
        saver: store!.saver,
      });
      return { r, note: `thread ${r.thread}${r.resumed ? " (resumed)" : ""}` };
    }
    if (framework === "claude") {
      const r = await runClaude({
        topic,
        log: single ? (l) => console.log(l) : undefined,
      });
      return { r, note: `the SDK's own total $${r.sdkDollars.toFixed(4)}` };
    }
    return { r: await runOpenAI({ topic }), note: "" };
  }

  await mkdir(REPORTS, { recursive: true });
  const results: ResearchResult[] = [];
  const failures: string[] = [];
  try {
    for (const framework of frameworks) {
      for (const topic of topics) {
        // One failed run is reported and the rest still run: the comparison
        // has already paid for the runs before it.
        try {
          const { r, note } = await runOne(framework, topic);
          results.push(r);
          const findings = r.findings
            .map((f) => `- ${f.claim} (${f.source})`)
            .join("\n");
          const file = path.join(REPORTS, `${framework}-${topic.id}.md`);
          await writeFile(
            file,
            `${r.report}\n\n## Findings\n\n${findings}\n`,
            "utf8",
          );
          if (single) console.log(`\n${r.report}\n\n${findings}\n`);
          console.log(
            `${framework} ${topic.id}: ${(r.ms / 1000).toFixed(1)} s, $${r.dollars.toFixed(4)}, ${r.findings.length} findings${note ? `, ${note}` : ""} -> ${path.relative(process.cwd(), file)}`,
          );
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          failures.push(`${framework} ${topic.id}: ${message}`);
          console.log(`${framework} ${topic.id}: FAILED, ${message}`);
        }
      }
    }
  } finally {
    await store?.close();
  }
  if (results.length > 0) console.log(`\n${comparisonTable(results)}\n`);
  if (failures.length > 0) {
    throw new Error(`${failures.length} runs failed:\n${failures.join("\n")}`);
  }
}

// Exit explicitly: the app's database pool keeps the process alive.
// The tools check the caller's role, and a command works as the operator.
asOperator(main).then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
