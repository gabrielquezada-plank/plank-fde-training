import { describe, expect, it } from "vitest";

import { modelFor } from "@/lib/routing";
import { LIVE_PROVIDER } from "@/lib/env";
import { extractMemories } from "@/lib/memory";

// Extraction calls the API through the AI SDK, which the Claude Code CLI
// cannot stand in for, so this runs only on the API key: pnpm test:live:api.
describe("extractMemories live", () => {
  it.runIf(LIVE_PROVIDER === "anthropic")(
    "returns at least one fact about the person on the small model",
    async () => {
      const facts = await extractMemories(
        modelFor("extract"),
        {
          user: "I run the support team, and please keep your answers short.",
          assistant: "Understood. I'll keep my answers short.",
        },
        [],
      );
      console.log("facts:", JSON.stringify(facts));
      expect(facts.length).toBeGreaterThan(0);
      expect(facts.some((f) => /the person/i.test(f.text))).toBe(true);
    },
  );
});
