import { parseArgs } from "node:util";

import { runClaude } from "@/lib/frameworks/claude";
import { checkpointer, runLangGraph } from "@/lib/frameworks/langgraph";
import { runOpenAI } from "@/lib/frameworks/openai";
import {
  type Framework,
  readTopics,
  type ResearchResult,
} from "@/lib/frameworks/researcher";

/**
 * pnpm frameworks --only <langgraph|claude|openai> [--topic <id>] [--thread <id>]
 *
 * Runs the research agent on a framework and prints each report, its
 * findings, and a line with the time, tool calls, tokens and dollars. Every
 * run calls Claude Haiku: langgraph and openai on the API key, which costs
 * money, and claude on the Claude Code login. A langgraph run on a --thread
 * that stopped midway continues from its last saved node.
 */

const FRAMEWORKS = ["langgraph", "claude", "openai"] as const;

function line(r: ResearchResult, extra = "") {
  return (
    `${r.framework} ${r.topic}: ${(r.ms / 1000).toFixed(1)} s, ${r.toolCalls.length} tool calls, ` +
    `${r.usage.input} in + ${r.usage.cacheRead} cached + ${r.usage.cacheWrite} cache writes, ` +
    `${r.usage.output} out, $${r.dollars.toFixed(4)}, ${r.findings.length} findings${extra}`
  );
}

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
  const framework: Framework | undefined = FRAMEWORKS.find(
    (f) => f === values.only,
  );
  if (!framework) throw new Error(`--only takes ${FRAMEWORKS.join(", ")}.`);
  const all = await readTopics();
  const topics = values.topic ? all.filter((t) => t.id === values.topic) : all;
  if (topics.length === 0) {
    throw new Error(`--topic takes ${all.map((t) => t.id).join(", ")}.`);
  }
  if (values.thread && (topics.length > 1 || framework !== "langgraph")) {
    throw new Error("--thread needs --only langgraph and a --topic.");
  }

  const store = framework === "langgraph" ? await checkpointer() : undefined;
  if (store && !store.durable) {
    console.log(
      "DATABASE_URL isn't a Postgres address, so checkpoints live in memory and a killed run can't be continued.\n",
    );
  }
  try {
    for (const topic of topics) {
      let summary: string;
      let r: ResearchResult;
      if (framework === "langgraph") {
        const run = await runLangGraph({
          topic,
          thread: values.thread,
          saver: store!.saver,
        });
        r = run;
        summary = line(
          run,
          `, thread ${run.thread}${run.resumed ? " (resumed)" : ""}`,
        );
      } else if (framework === "claude") {
        const run = await runClaude({ topic, log: (l) => console.log(l) });
        r = run;
        summary = line(
          run,
          `, the SDK's own total $${run.sdkDollars.toFixed(4)}`,
        );
      } else {
        r = await runOpenAI({ topic });
        summary = line(r);
      }
      console.log(`\n## ${topic.id}\n\n${r.report}\n`);
      for (const f of r.findings) console.log(`- ${f.claim} (${f.source})`);
      console.log(`\n${summary}\n`);
    }
  } finally {
    await store?.close();
  }
}

// Exit explicitly: the app's database pool keeps the process alive.
main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
