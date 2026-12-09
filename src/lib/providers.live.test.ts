import { describe, expect, it } from "vitest";

import { anthropic } from "@/lib/providers";

// Proves the integration works against the real API, not that answers are
// good, so it uses the small model. Run with pnpm test:live.
describe("anthropic() live", () => {
  it("answers a one-word question and reports usage", async () => {
    let reply = "";
    const usage = await anthropic().stream(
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
