import { describe, expect, it } from "vitest";

import { LIVE_PROVIDER } from "@/lib/env";
import { ASKS, dryRun, proposeRule } from "@/lib/rule-proposal";

// What the scripted tests can't show: the real model, given the grammar,
// writes a routing rule that parses and sends the right ticket to the right
// team. One call on pnpm test:live (the subscription), or on the API key
// with pnpm test:live:api.
describe("proposeRule live", () => {
  it("writes a routing rule that parses and routes a ticket to finance", async () => {
    const { rule, line } = await proposeRule(
      'Send tickets with the label "chargeback" to the finance team.',
      ASKS[LIVE_PROVIDER],
    );
    console.log(line);
    expect(rule.on).toBe("ticket");
    const [result] = dryRun(rule, [
      {
        ref: "#1",
        record: {
          title: "Customer disputes a card",
          labels: ["chargeback"],
          team: null,
        },
      },
    ]);
    expect(result.changes).toContainEqual(
      expect.objectContaining({ field: "team", to: "finance" }),
    );
  });
});
