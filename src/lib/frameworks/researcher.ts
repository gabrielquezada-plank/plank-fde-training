import { readFile } from "node:fs/promises";
import path from "node:path";

import { z } from "zod";

import { type Finding, type Notebook } from "@/lib/frameworks/tools";
import { callCost, type CallUsage } from "@/lib/providers";

/**
 * The research agent every framework runs: the same model, instructions,
 * step limit and result, so the frameworks differ only in the machinery
 * around it.
 */

export const MODEL = "claude-haiku-5-5";

/** The most model turns a run may take. */
export const MAX_STEPS = 20;

export const INSTRUCTIONS = `You are WorkBot's research desk. Research the question you are given, then write a short report on it.

1. Search with web_search, and read the most promising results with read_url. Rely only on what you read, never on what you already know.
2. Save each fact the report will use with save_finding, citing the title of the document it came from, as soon as you read it.
3. When you have enough, usually 3 to 7 findings, call write_report once with the report in Markdown: answer the question first, then the details, citing each source by its title.`;

export const Topic = z.strictObject({
  id: z.string().regex(/^[a-z-]+$/),
  question: z.string().min(1),
  /** The knowledge base documents that answer it, as section/slug. */
  sources: z.array(z.string()).min(1),
});
export type Topic = z.infer<typeof Topic>;

const TOPICS = path.join(process.cwd(), "content", "eval", "topics.json");

export async function readTopics(): Promise<Topic[]> {
  return z.array(Topic).parse(JSON.parse(await readFile(TOPICS, "utf8")));
}

export type Framework = "langgraph" | "claude" | "openai";

/** What every framework's run returns. */
export type ResearchResult = {
  framework: Framework;
  topic: string;
  report: string;
  findings: Finding[];
  toolCalls: { name: string; input: unknown }[];
  usage: CallUsage;
  dollars: number;
  ms: number;
};

/**
 * A finished run's result from its notebook, priced at the model's published
 * prices with cached input at its own price. A run that wrote no report
 * failed, and throws.
 */
export function resultOf(run: {
  framework: Framework;
  topic: string;
  notebook: Notebook;
  toolCalls: ResearchResult["toolCalls"];
  usage: CallUsage;
  startedAt: number;
}): ResearchResult {
  const { notebook, startedAt, ...rest } = run;
  if (!notebook.report) {
    throw new Error(`The ${run.framework} run wrote no report.`);
  }
  const dollars = callCost(MODEL, run.usage);
  if (dollars === undefined) throw new Error(`${MODEL} has no price.`);
  return {
    ...rest,
    report: notebook.report,
    findings: notebook.findings,
    dollars,
    ms: Date.now() - startedAt,
  };
}

const TABLE_HEAD = [
  "| Framework | Topic | Time | Tool calls | Input | Cached | Cache writes | Output | Dollars | Findings |",
  "| --- | --- | --: | --: | --: | --: | --: | --: | --: | --: |",
];

const cells = (values: (string | number)[]) => `| ${values.join(" | ")} |`;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const usd = (d: number) => `$${d.toFixed(4)}`;
const whole = (n: number) => Math.round(n);

/**
 * The comparison as a Markdown table: a row per run, then a row per
 * framework with its totals and, in brackets, its average per run.
 */
export function comparisonTable(results: ResearchResult[]): string {
  const columns: [
    (r: ResearchResult) => number,
    (n: number) => string | number,
  ][] = [
    [(r) => r.ms, seconds],
    [(r) => r.toolCalls.length, whole],
    [(r) => r.usage.input, whole],
    [(r) => r.usage.cacheRead, whole],
    [(r) => r.usage.cacheWrite, whole],
    [(r) => r.usage.output, whole],
    [(r) => r.dollars, usd],
    [(r) => r.findings.length, whole],
  ];
  const rows = results.map((r) =>
    cells([r.framework, r.topic, ...columns.map(([of, show]) => show(of(r)))]),
  );
  const frameworks = [...new Set(results.map((r) => r.framework))];
  const totals = frameworks.map((framework) => {
    const runs = results.filter((r) => r.framework === framework);
    return cells([
      `**${framework} total (average)**`,
      `${runs.length} runs`,
      ...columns.map(([of, show]) => {
        const total = runs.reduce((sum, r) => sum + of(r), 0);
        return `${show(total)} (${show(total / runs.length)})`;
      }),
    ]);
  });
  return [...TABLE_HEAD, ...rows, ...totals].join("\n");
}
