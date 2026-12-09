import { describe, expect, it } from "vitest";

import { LIVE_PROVIDER } from "@/lib/env";
import { providers } from "@/lib/providers";
import { calculator, type ToolCall } from "@/lib/tools";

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
      { text: (delta) => (reply += delta) },
    );
    expect(reply.toLowerCase()).toContain("blue");
    expect(usage.inputTokens).toBeGreaterThan(0);
    expect(usage.outputTokens).toBeGreaterThan(0);
  });

  // The CLI provider runs no WorkBot tools, so this one needs the API:
  // pnpm test:live:api -t calculator.
  it.runIf(LIVE_PROVIDER === "anthropic")(
    "answers 1234 * 5678 by calling the calculator",
    async () => {
      let reply = "";
      const calls: ToolCall[] = [];
      await providers[LIVE_PROVIDER]().stream(
        {
          model: "claude-haiku-5-5",
          messages: [{ role: "user", content: "What is 1234 * 5678?" }],
          tools: [calculator],
          maxTokens: 300,
        },
        {
          text: (delta) => (reply += delta),
          tool: (call) => {
            console.log("tool call:", call);
            calls.push(call);
          },
        },
      );
      expect(calls[0]).toMatchObject({ name: "calculator", isError: false });
      expect(calls[0].result).toBe("7006652");
      expect(reply.replace(/[,\s]/g, "")).toContain("7006652");
    },
  );
});
