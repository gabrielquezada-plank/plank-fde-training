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
import { readPolicies, searchPolicies, type Policy } from "@/lib/policies";
import { readUrl, tool, webSearch, type Tool } from "@/lib/tools";

/** The tool that ends an investigation. */
export const WRITE_REPORT = "write_report";

/** What the agent learned, and where: a policy slug or a URL. */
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

Work in this order. First search the knowledge base with the question's key words. Then read each policy that looks relevant, in full. Save every fact that bears on the question with save_finding as you find it, with its source: the policy's slug, or the page's URL. When you have what you need, call write_report once, with the answer first and a list of the sources you used.

Before each tool call, say in one sentence what you are about to do and why.

Use external sources (web search, pages) only when the company's documents don't cover the question, and only if those tools are offered.

Never guess. State only what a source says, with its figures as written. If no document answers the question, say so in the report and name the team that owns the closest policy, so the person knows whom to ask.`;

/**
 * The tools for one investigation. Built per run, because save_finding keeps
 * the run's own findings; the registry's tools are shared between runs, and
 * these are not. Web search and page reading join only with a search key, as
 * in the chat.
 */
export function investigationTools(
  findings: Finding[],
  policies: Policy[],
  braveKey = BRAVE_SEARCH_KEY,
): Tool[] {
  return [
    tool({
      name: "search_knowledge_base",
      description:
        "Searches the company's policies for a question's words and returns the matching policies, best first, with their slugs and the lines that matched. Call it first.",
      input: z.object({
        query: z.string().min(1).describe("The question or its key words"),
      }),
      run: async ({ query }) => {
        const matches = await searchPolicies(query, policies);
        if (matches.length === 0) return "No policy mentions those words.";
        return matches
          .map(
            (m) =>
              `${m.slug}: ${m.title} (owner: ${m.owner}, score ${m.score})\n` +
              m.lines
                .slice(0, 5)
                .map((line) => `  ${line}`)
                .join("\n"),
          )
          .join("\n\n");
      },
    }),
    tool({
      name: "read_policy",
      description:
        "Reads one policy in full by its slug, as search_knowledge_base lists it. Call it before relying on a policy.",
      input: z.object({
        slug: z.string().min(1).describe("The policy's slug"),
      }),
      run: ({ slug }) => {
        const policy = policies.find((p) => p.slug === slug);
        if (!policy) {
          throw new Error(
            `No policy has the slug "${slug}". Search the knowledge base for the right slug.`,
          );
        }
        return `${policy.title} (slug: ${policy.slug}, owner: ${policy.owner}, updated ${policy.updated})\n\n${policy.body}`;
      },
    }),
    tool({
      name: "save_finding",
      description:
        "Saves one fact that bears on the question, with its source: a policy slug or a URL. Call it for each fact as you find it.",
      input: z.object({
        text: z.string().min(1).describe("The fact, in one sentence"),
        source: z.string().min(1).describe("A policy slug or a URL"),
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
  /** The policies to search; read from content/policies when missing. */
  policies?: Policy[];
  braveKey?: string;
};

/**
 * Investigates one question with an agent that searches and reads the
 * policies, saves findings and writes a report. A run that stops before the
 * report still returns its findings, so a partial run is still useful.
 */
export async function investigate(
  question: string,
  options: InvestigateOptions,
): Promise<Investigation> {
  const findings: Finding[] = [];
  const policies = options.policies ?? (await readPolicies());
  const result = await runAgent({
    model: options.model,
    system: INVESTIGATION_PROMPT,
    task: question,
    tools: investigationTools(findings, policies, options.braveKey),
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
