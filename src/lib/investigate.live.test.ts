import { describe, expect, it } from "vitest";

import { chatModel } from "@/lib/chat";
import { LIVE_PROVIDER } from "@/lib/env";
import { investigate } from "@/lib/investigate";

// The agent runs tools through the AI SDK, which the Claude Code CLI cannot
// stand in for, so this runs only on the API key: pnpm test:live:api.
describe("investigate live", () => {
  it.runIf(LIVE_PROVIDER === "anthropic")(
    "reports that a $250 refund needs the support lead, citing the $200 limit",
    async () => {
      const result = await investigate(
        "Can a support agent, a person on the support team, approve a $250 refund alone?",
        {
          analyst: chatModel("claude-haiku-5-5"),
          specialist: chatModel("claude-haiku-5-5"),
        },
        { braveKey: "", limits: { steps: 10, dollars: 0.1, seconds: 150 } },
      );
      console.log(
        `stopped: ${result.stopped}, ${result.steps} steps, $${result.total.toFixed(4)}\n${result.report}`,
      );
      expect(result.complete).toBe(true);
      expect(result.report).toContain("$200");
      expect(result.findings.map((f) => f.source).join(" ")).toContain(
        "policies/customer-refunds",
      );
    },
  );
});
