import { parseArgs } from "node:util";

import { checkpointer, runLangGraph } from "@/lib/frameworks/langgraph";
import { readTopics } from "@/lib/frameworks/researcher";

/**
 * pnpm frameworks [--only langgraph] [--topic <id>] [--thread <id>]
 *
 * Runs the research agent on a framework and prints each report, its
 * findings, and a line with the time, tool calls, tokens and dollars. Every
 * run calls Claude Haiku on the API key, so it costs money. A run on a
 * --thread that stopped midway continues from its last saved node.
 */

const FRAMEWORKS = ["langgraph"] as const;

// A function, not top-level await: tsx compiles this file to CommonJS.
async function main() {
  const { values } = parseArgs({
    options: {
      only: { type: "string", default: "langgraph" },
      topic: { type: "string" },
      thread: { type: "string" },
    },
    strict: true,
  });
  if (!FRAMEWORKS.some((f) => f === values.only)) {
    throw new Error(`--only takes ${FRAMEWORKS.join(", ")}.`);
  }
  const all = await readTopics();
  const topics = values.topic ? all.filter((t) => t.id === values.topic) : all;
  if (topics.length === 0) {
    throw new Error(`--topic takes ${all.map((t) => t.id).join(", ")}.`);
  }
  if (values.thread && topics.length > 1) {
    throw new Error("--thread needs a --topic: a thread is one run.");
  }

  const store = await checkpointer();
  if (!store.durable) {
    console.log(
      "DATABASE_URL isn't a Postgres address, so checkpoints live in memory and a killed run can't be continued.\n",
    );
  }
  try {
    for (const topic of topics) {
      const r = await runLangGraph({
        topic,
        thread: values.thread,
        saver: store.saver,
      });
      console.log(`## ${topic.id}\n\n${r.report}\n`);
      for (const f of r.findings) console.log(`- ${f.claim} (${f.source})`);
      console.log(
        `\nlanggraph ${topic.id}: ${(r.ms / 1000).toFixed(1)} s, ${r.toolCalls.length} tool calls, ` +
          `${r.usage.input} in + ${r.usage.cacheRead} cached + ${r.usage.cacheWrite} cache writes, ` +
          `${r.usage.output} out, $${r.dollars.toFixed(4)}, ${r.findings.length} findings, ` +
          `thread ${r.thread}${r.resumed ? " (resumed)" : ""}\n`,
      );
    }
  } finally {
    await store.close();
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
