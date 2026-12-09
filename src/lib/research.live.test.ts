import { describe, expect, it } from "vitest";

import { LIVE_PROVIDER } from "@/lib/env";
import { providers } from "@/lib/providers";
import { research, type Source } from "@/lib/research";

// The small model in both roles: this proves the chain works end to end, not
// that the answers are good.
describe(`research on ${LIVE_PROVIDER}`, () => {
  it("answers the refund question citing the refunds policy", async () => {
    const spent: string[] = [];
    const { answer, sources } = await research(
      "How much can a support agent refund without approval?",
      providers[LIVE_PROVIDER](),
      {
        step: (message) => console.log(message),
        text: () => {},
        spend: (model) => spent.push(model),
      },
      {
        models: { small: "claude-haiku-5-5", large: "claude-haiku-5-5" },
        braveKey: "",
      },
    );
    console.log(answer);
    const refunds = sources.find(
      (s: Source) => s.location === "/policies/customer-refunds",
    );
    expect(refunds).toBeDefined();
    expect(answer).toContain(`[${refunds!.number}]`);
    expect(answer).toContain("$200");
    expect(spent.length).toBeGreaterThanOrEqual(3);
  });
});
