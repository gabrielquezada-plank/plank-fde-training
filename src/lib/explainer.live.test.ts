import { describe, expect, it } from "vitest";

import { LIVE_PROVIDER } from "@/lib/env";
import { explain } from "@/lib/explainer";

// The Agent SDK runs Claude Code on its own login, never the API key, so this
// runs with pnpm test:live (the subscription) and not again under :api.
describe("explain live", () => {
  it.runIf(LIVE_PROVIDER === "claude-cli")(
    "researches first, writes before the last edit, and cites the $200 limit",
    async () => {
      const result = await explain(
        "Why was my refund only $200 when I paid $250?",
        {},
        undefined,
        "claude-haiku-5-5",
      );
      console.log(
        `${result.approved ? "APPROVED" : "NOT APPROVED"} in ${result.turns} turns, $${result.cost.toFixed(4)}, credential ${result.credential}${result.error ? `, error ${result.error}` : ""}\n${result.reply}`,
      );
      const handoffs = result.trace
        .filter((e) => e.event === "call" && e.to)
        .map((e) => e.to);
      expect(result.error).toBeUndefined();
      expect(handoffs[0]).toBe("researcher");
      expect(handoffs.indexOf("writer")).toBeGreaterThan(-1);
      expect(handoffs.indexOf("writer")).toBeLessThan(
        handoffs.lastIndexOf("editor"),
      );
      expect(result.reply).toContain("200");
    },
    300_000,
  );
});
