import { describe, expect, it } from "vitest";

import { asOperator } from "@/lib/caller";
import { LIVE_PROVIDER } from "@/lib/env";
import { investigate } from "@/lib/investigate";
import { modelFor } from "@/lib/routing";

// The agent runs tools through the AI SDK, which the Claude Code CLI cannot
// stand in for, so this runs only on the API key: pnpm test:live:api. What
// the scripted tests can't show: one run reads both the knowledge base and a
// public page, and reports from both. The page is books.toscrape.com, a
// public demo store made to be read by programs.
describe("investigate live", () => {
  it.runIf(LIVE_PROVIDER === "anthropic")(
    "reads the vendor onboarding policy and a public store page, and reports from both",
    async () => {
      const result = await asOperator(() =>
        investigate(
          "We want to buy books from a new supplier, the store at https://books.toscrape.com/. How long does it take to onboard a new vendor, and what does the store charge for the book 'A Light in the Attic'?",
          modelFor("research"),
          { braveKey: "", limits: { steps: 12, dollars: 0.3, seconds: 180 } },
        ),
      );
      const sources = result.findings.map((f) => f.source).join(" ");
      console.log(
        `stopped: ${result.stopped}, ${result.steps} steps, $${result.total.toFixed(4)}\nsources: ${sources}\n${result.report}`,
      );
      expect(result.complete).toBe(true);
      expect(sources).toContain("vendor-onboarding");
      expect(sources).toContain("books.toscrape.com");
      expect(result.report).toContain("51.77");
      expect(result.total).toBeLessThan(0.3);
    },
  );
});
