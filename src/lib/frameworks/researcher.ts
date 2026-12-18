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
