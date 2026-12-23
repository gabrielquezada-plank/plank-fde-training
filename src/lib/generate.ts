import { z } from "zod";

import { catalogFor } from "@/lib/catalog";
import type { RequestSummary } from "@/lib/requests";

/** A json-render spec: the page on screen, sent back for an edit. */
export const PageSpec = z.object({
  root: z.string(),
  elements: z.record(
    z.string(),
    z.looseObject({
      type: z.string(),
      props: z.record(z.string(), z.unknown()),
    }),
  ),
  state: z.record(z.string(), z.unknown()).optional(),
});
export type PageSpec = z.infer<typeof PageSpec>;

const RULES = [
  "Build the page for WorkBot's employees from the company data below. Use these numbers as they are and never invent figures.",
  "Start with a Page as the root. Use the catalog's components only.",
  "Show counts with Metric, comparisons with BarChart or PieChart, and lists of requests with Table or Timeline.",
  "A form files a request with the submit_request action, binding its fields to state under /form.",
];

/**
 * The instructions for one page: the catalog's prompt for the customer's
 * teams, the company's numbers and, for an edit, the page on screen. The data
 * goes here rather than in the user message, so an edit keeps the same
 * numbers in view. This module stays free of server code, since the
 * browser's page builder reads PageSpec, so the route passes the teams.
 */
export function generateInstructions(
  summary: RequestSummary,
  teams: readonly { id: string; label: string }[],
  currentSpec?: PageSpec,
): string {
  const parts = [
    catalogFor(teams).prompt({
      system:
        "You are WorkBot's page builder. You turn a request for a dashboard, a form or a timeline into a page, as JSONL patches.",
      customRules: RULES,
    }),
    `COMPANY DATA (use these numbers as they are and never invent figures):\n${JSON.stringify(summary, null, 2)}`,
  ];
  // useUIStream sends an empty spec (root "") for a fresh page: no edit then.
  if (currentSpec?.root) {
    parts.push(
      `CURRENT PAGE (the page on screen). Edit it with patches: change only what the request asks for and keep the rest. Always answer with at least one patch. A request to refresh or update the page means its numbers: rewrite every element that shows a count, chart or list from the COMPANY DATA above, which is current.\n${JSON.stringify(currentSpec)}`,
    );
  }
  return parts.join("\n\n");
}
