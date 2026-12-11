import { z } from "zod";

import { searchPolicies, type Policy } from "@/lib/policies";
import { tool, type Tool } from "@/lib/tools";

/**
 * The knowledge base's tools, shared by every agent that reads the policies:
 * the investigation agent and the reply pipeline's researcher. Each takes the
 * policies to work on, so a run reads them once and tests can pass their own.
 */

/** Searches the policies and lists the matches, best first. */
export function searchKnowledgeBase(policies: Policy[]): Tool {
  return tool({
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
  });
}

/** Reads one policy in full; an unknown slug throws, as a tool error. */
export function readPolicy(policies: Policy[]): Tool {
  return tool({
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
  });
}
