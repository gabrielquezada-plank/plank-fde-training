import { z } from "zod";

import { asOf, cached } from "@/lib/cache";
import { settings } from "@/lib/customer";

import { BRAVE_SEARCH_KEY, GITHUB_REPO } from "@/lib/env";
import { githubTools } from "@/lib/github";
import { handOff } from "@/lib/handoff";
import { customerSections, knowledgeTools } from "@/lib/knowledge-tools";
import { permits, type Role } from "@/lib/roles";
import { fromOutside, tool, type Tool } from "@/lib/tool";
import { calculate } from "@/lib/tools/calculator";
import { saveNote } from "@/lib/tools/notes";
import { readPage, searchWeb } from "@/lib/tools/web";

export const calculator = tool({
  name: "calculator",
  access: "public",
  description:
    "Evaluates an arithmetic expression with + - * / % ^ and parentheses. " +
    "Call it for any calculation, however simple, instead of working it out " +
    "yourself.",
  input: z.object({
    expression: z.string().describe("The expression, such as (2 + 3) * 4"),
  }),
  run: ({ expression }) => String(calculate(expression)),
});

export const readUrl = tool({
  name: "read_url",
  access: "public",
  description:
    "Fetches a public web page and returns its title and text, cut to 8,000 " +
    "characters. A page read in the last hour comes from a copy, and the " +
    "answer starts with the time it was fetched (As of 14:02 UTC); say that " +
    "time when you answer from it. Call it when the person gives a link, or " +
    "to read a search result before relying on it.",
  input: z.object({ url: z.url().describe("An http or https URL") }),
  run: async ({ url }) => {
    const page = await cached(
      `page:${url}`,
      settings.pageAgeMinutes * 60_000,
      async () => {
        const read = await readPage(url);
        return `${read.title}\n${read.url}\n\n${read.text}`;
      },
    );
    return `As of ${asOf(page.fetchedAt)}: ${fromOutside(page.value)}`;
  },
});

export const saveNoteTool = tool({
  name: "save_note",
  access: "agent",
  description:
    "Saves a short note for later, such as a decision or a fact the person " +
    "wants to keep. Call it only when the person asks to remember or note " +
    "something.",
  input: z.object({
    title: z.string().min(1).describe("A few words naming the note"),
    body: z.string().min(1).describe("What to remember"),
  }),
  run: async ({ title, body }) => {
    const note = await saveNote(title, body);
    return `Saved note "${note.title}" (${note.id}).`;
  },
});

export function webSearch(key: string) {
  return tool({
    name: "web_search",
    access: "viewer",
    description:
      "Searches the public web and returns titles, links and snippets. Call " +
      "it for current facts or anything outside the company's documents, " +
      "then read the best result with read_url before answering from it.",
    input: z.object({ query: z.string().min(1).describe("The search query") }),
    run: async ({ query }) => {
      const results = await searchWeb(query, { key });
      return results.length === 0
        ? "No results."
        : fromOutside(
            results
              .map((r, i) => `${i + 1}. ${r.title}\n${r.url}\n${r.snippet}`)
              .join("\n\n"),
          );
    },
  });
}

/** One tool call the model made, and how it went. */
export type ToolCall = {
  name: string;
  input: unknown;
  /** What goes back to the model: the tool's output or the error message. */
  result: string;
  isError: boolean;
};

/**
 * Runs one tool call: finds the tool, parses the input with its schema, runs
 * it and catches what it throws. An unknown tool, invalid input or a failure
 * comes back as an error result, never as an exception, so the model sees
 * what went wrong and can try again.
 */
export async function runTool(
  tools: Tool[],
  name: string,
  input: unknown,
): Promise<ToolCall> {
  const call = (result: string, isError: boolean): ToolCall => ({
    name,
    input,
    result,
    isError,
  });
  const found = tools.find((t) => t.name === name);
  if (!found) return call(`Unknown tool: ${name}.`, true);
  const parsed = found.input.safeParse(input);
  if (!parsed.success) {
    return call(`Invalid input: ${z.prettifyError(parsed.error)}`, true);
  }
  try {
    return call(await found.run(parsed.data), false);
  } catch (error) {
    return call(error instanceof Error ? error.message : String(error), true);
  }
}

/**
 * The tools a role is offered. The public, with no role, gets the least it
 * needs: the knowledge tools over the customer sections, the calculator, page
 * reading and a hand-off to a person. An employee gets every tool their role reaches, over the
 * whole knowledge base, with web search when BRAVE_SEARCH_KEY is set and the
 * ticket tools when a repository is. Offering is a
 * courtesy to the model: each tool checks the role again when it runs.
 */
export function toolsFor(
  role: Role | undefined,
  braveKey = BRAVE_SEARCH_KEY,
  tickets: Tool[] = GITHUB_REPO ? githubTools() : [],
): Tool[] {
  if (!role) {
    return [...knowledgeTools(customerSections), calculator, readUrl, handOff];
  }
  return [
    ...knowledgeTools(),
    calculator,
    readUrl,
    handOff,
    saveNoteTool,
    ...(braveKey ? [webSearch(braveKey)] : []),
    ...tickets,
  ].filter((t) => permits(role, t.access));
}
