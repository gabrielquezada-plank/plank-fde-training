import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";

import { modelFor } from "@/lib/routing";
import { summarize } from "@/lib/context";
import { LIVE_PROVIDER } from "@/lib/env";

const message = (
  id: string,
  role: "user" | "assistant",
  text: string,
): UIMessage => ({
  id,
  role,
  parts: [{ type: "text", text }],
});

// The summary calls the API through the AI SDK, which the Claude Code CLI
// cannot stand in for, so this runs only on the API key: pnpm test:live:api.
describe("summarize live", () => {
  it.runIf(LIVE_PROVIDER === "anthropic")(
    "summarizes 3 real messages on the small model, under 150 words",
    async () => {
      const summary = await summarize(modelFor("summarize"), [
        message(
          "u1",
          "user",
          "A customer wants a refund of $180 for order 4411.",
        ),
        message(
          "a1",
          "assistant",
          "Support agents can refund up to $200 without approval, so you can approve it.",
        ),
        message("u2", "user", "Great, I'll approve it today."),
      ]);
      console.log("summary:", summary);
      expect(summary).toMatch(/4411/);
      expect(summary.split(/\s+/).length).toBeLessThan(150);
    },
  );
});
