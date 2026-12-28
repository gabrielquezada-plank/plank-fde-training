import { z } from "zod";

import { embedder } from "@/lib/embeddings";
import { BRAVE_SEARCH_KEY } from "@/lib/env";
import { find, getDocument } from "@/lib/knowledge";
import { tool, type Tool } from "@/lib/tool";
import { MAX_CHARS, readPage, searchWeb } from "@/lib/tools/web";

/**
 * The research desk's 4 tools, written once as plain functions so each
 * framework only wraps them. The findings and the report go to a notebook the
 * run owns; a framework's own state reads from it, so the two stay in step.
 */

/** A knowledge base document's address: knowledge://section/slug. */
export const KNOWLEDGE = "knowledge://";

/** How many documents a search returns. */
const SEARCH_LIMIT = 5;

export const Finding = z.strictObject({
  claim: z.string().min(1).describe("One fact, in a sentence"),
  source: z
    .string()
    .min(1)
    .describe("The title of the document or page it came from"),
});
export type Finding = z.infer<typeof Finding>;

/** What a run saved: its findings, and its report once written. */
export type Notebook = { findings: Finding[]; report?: string };

export const notebook = (): Notebook => ({ findings: [] });

export type ResearchToolOptions = {
  /** Searches the web when set, and the knowledge base otherwise. */
  braveKey?: string;
  /** For tests: a fake fetch for search and pages. */
  fetch?: typeof globalThis.fetch;
};

/** The 4 tools, saving into the given notebook. */
export function researchTools(
  into: Notebook,
  { braveKey = BRAVE_SEARCH_KEY, fetch }: ResearchToolOptions = {},
): Tool[] {
  const webSearch = tool({
    name: "web_search",
    access: "viewer",
    description: braveKey
      ? "Searches the web and returns up to 5 results, each as its title, address and a snippet. Read a result with read_url before relying on it."
      : `Searches the company's knowledge base and returns up to ${SEARCH_LIMIT} documents, each as its title, the best matching section and its ${KNOWLEDGE} address. Read a result with read_url before relying on it.`,
    input: z.object({ query: z.string().min(1).describe("The search query") }),
    run: async ({ query }) => {
      const results = braveKey
        ? (await searchWeb(query, { key: braveKey, fetch })).map(
            (r) => `${r.title}\n${r.url}\n${r.snippet}`,
          )
        : await searchKnowledge(query);
      return results.length === 0
        ? "No results."
        : results.map((r, i) => `${i + 1}. ${r}`).join("\n\n");
    },
  });

  const readUrl = tool({
    name: "read_url",
    access: "viewer",
    description: `Reads a search result by its address, a web page (http or https) or a knowledge base document (${KNOWLEDGE}section/slug), and returns its text under its title. Cite that title as the source.`,
    input: z.object({
      url: z
        .string()
        .refine(
          (url) => url.startsWith(KNOWLEDGE) || /^https?:\/\//.test(url),
          `An http, https or ${KNOWLEDGE} address`,
        )
        .describe("The address a search returned"),
    }),
    run: async ({ url }) => {
      if (url.startsWith(KNOWLEDGE)) {
        const doc = await getDocument(url.slice(KNOWLEDGE.length));
        if (!doc) throw new Error(`There is no document at ${url}.`);
        return `# ${doc.title}\n${url}\n\n${doc.body.slice(0, MAX_CHARS)}`;
      }
      const page = await readPage(url, { fetch });
      return `# ${page.title}\n${page.url}\n\n${page.text}`;
    },
  });

  const saveFinding = tool({
    name: "save_finding",
    access: "agent",
    description:
      "Saves one fact you read, with the title of its source. Save each fact the report will use, as soon as you read it.",
    input: Finding,
    run: (finding) => {
      into.findings.push(finding);
      return `Saved finding ${into.findings.length}.`;
    },
  });

  const writeReport = tool({
    name: "write_report",
    access: "agent",
    description:
      "Writes the final report, in Markdown, from the saved findings, citing each source by its title. Call it once, last.",
    input: z.object({
      report: z.string().min(1).describe("The report, in Markdown"),
    }),
    run: ({ report }) => {
      into.report = report;
      return "Report saved.";
    },
  });

  return [webSearch, readUrl, saveFinding, writeReport];
}

/** The best documents for a query, one line block each, best first. */
async function searchKnowledge(query: string): Promise<string[]> {
  const { hits } = await find(query, embedder, undefined, SEARCH_LIMIT * 4);
  const best = new Map<string, (typeof hits)[number]>();
  for (const hit of hits) if (!best.has(hit.path)) best.set(hit.path, hit);
  return [...best.values()]
    .slice(0, SEARCH_LIMIT)
    .map((h) => `${h.title} (${h.heading})\n${KNOWLEDGE}${h.path}`);
}
