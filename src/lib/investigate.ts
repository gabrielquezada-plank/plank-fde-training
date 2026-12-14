import type { LanguageModel } from "ai";
import { z } from "zod";

import {
  runAgent,
  type AgentEvents,
  type AgentLimits,
  type AgentResult,
  type Stopped,
} from "@/lib/agent";
import { BRAVE_SEARCH_KEY } from "@/lib/env";
import { knowledgeTools } from "@/lib/knowledge-tools";
import { tool, type Tool } from "@/lib/tool";
import { readUrl, webSearch } from "@/lib/tools";

/** The tool that ends an investigation. */
export const WRITE_REPORT = "write_report";

/** What the agent learned, and where: a knowledge base path or a URL. */
export type Finding = { text: string; source: string };

/** An investigation's outcome, the same shape however the run ended. */
export type Investigation = {
  /** The report, or, for a run cut off before one, what it found so far. */
  report: string;
  /** Whether the agent finished: wrote a report or answered in text. */
  complete: boolean;
  stopped: Stopped;
  findings: Finding[];
  steps: number;
  usage: AgentResult["usage"];
  cost: AgentResult["cost"];
};

export const INVESTIGATION_PROMPT = `You are WorkBot's investigator. You answer one question for an employee from the company's documents, and you show your sources.

Work in this order. First call find with the question's key words. Then read each section that looks relevant with cat, by the path find gave; use grep for an exact figure or phrase, and ls to see a document's other sections. Save every fact that bears on the question with save_finding as you find it, with its source: the path you read it at, such as policies/customer-refunds#what-agents-can-approve, or the page's URL. When you have what you need, call write_report once, with the answer first and a list of the sources you used.

Before each tool call, say in one sentence what you are about to do and why.

Use external sources (web search, pages) only when the company's documents don't cover the question, and only if those tools are offered.

Never guess. State only what a source says, with its figures as written. If no document answers the question, say so in the report and name the team that owns the closest document, so the person knows whom to ask.`;

/**
 * The tools for one investigation: the knowledge tools over every section,
 * since the agent works for an employee. Built per run, because save_finding
 * keeps the run's own findings. Web search and page reading join only with a
 * search key, as in the chat.
 */
export function investigationTools(
  findings: Finding[],
  braveKey = BRAVE_SEARCH_KEY,
): Tool[] {
  return [
    ...knowledgeTools(),
    tool({
      name: "save_finding",
      description:
        "Saves one fact that bears on the question, with its source: the knowledge base path it came from, or a URL. Call it for each fact as you find it.",
      input: z.object({
        text: z.string().min(1).describe("The fact, in one sentence"),
        source: z
          .string()
          .min(1)
          .describe("A path such as faq/returns#starting-a-return, or a URL"),
      }),
      run: ({ text, source }) => {
        findings.push({ text, source });
        return `Saved finding ${findings.length}.`;
      },
    }),
    tool({
      name: WRITE_REPORT,
      description:
        "Writes the final report and ends the investigation: the answer first, then the sources used. Call it once, last.",
      input: z.object({
        report: z.string().min(1).describe("The report, with its sources"),
      }),
      run: () => "Report written.",
    }),
    ...(braveKey ? [webSearch(braveKey), readUrl] : []),
  ];
}

/** The findings as a numbered list with sources. */
export function formatFindings(findings: Finding[]): string {
  return findings.length === 0
    ? "No findings were saved."
    : findings
        .map((f, i) => `${i + 1}. ${f.text} (source: ${f.source})`)
        .join("\n");
}

export type InvestigateOptions = {
  model: LanguageModel;
  limits?: AgentLimits;
  on?: AgentEvents;
  braveKey?: string;
};

/**
 * Investigates one question with an agent that searches and reads the
 * knowledge base, saves findings and writes a report. A run that stops before the
 * report still returns its findings, so a partial run is still useful.
 */
export async function investigate(
  question: string,
  options: InvestigateOptions,
): Promise<Investigation> {
  const findings: Finding[] = [];
  const result = await runAgent({
    model: options.model,
    system: INVESTIGATION_PROMPT,
    task: question,
    tools: investigationTools(findings, options.braveKey),
    done: WRITE_REPORT,
    limits: options.limits,
    on: options.on,
  });

  const outcome = {
    stopped: result.stopped,
    findings,
    steps: result.steps,
    usage: result.usage,
    cost: result.cost,
  };
  // The done tool and a plain text answer both finish the task.
  if (result.stopped === "answered") {
    const report = result.done
      ? (result.done.input as { report: string }).report
      : result.text;
    return { ...outcome, report, complete: true };
  }
  return {
    ...outcome,
    complete: false,
    report: `The investigation stopped (${result.stopped}) before a report was written.\n\nFindings so far:\n${formatFindings(findings)}`,
  };
}
