import { describe, expect, it } from "vitest";

import { LIVE_PROVIDER } from "@/lib/env";
import { providers } from "@/lib/providers";

// Proves the integration works against a real model, not that answers are
// good, so it uses the small model. pnpm test:live runs it through the Claude
// Code CLI on the subscription; pnpm test:live:api uses the API key.
describe(`${LIVE_PROVIDER} live`, () => {
  it("answers a one-word question and reports usage", async () => {
    let reply = "";
    const usage = await providers[LIVE_PROVIDER]().stream(
      {
        model: "claude-haiku-5-5",
        system: "Answer in one word.",
        messages: [
          { role: "user", content: "What color is a clear daytime sky?" },
        ],
        maxTokens: 50,
      },
      (delta) => (reply += delta),
    );
    expect(reply.toLowerCase()).toContain("blue");
    expect(usage.inputTokens).toBeGreaterThan(0);
    expect(usage.outputTokens).toBeGreaterThan(0);
  });
});
