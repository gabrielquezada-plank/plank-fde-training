import { describe, expect, it } from "vitest";
import { z } from "zod";

import { chatModel } from "@/lib/chat";
import { LIVE_PROVIDER } from "@/lib/env";
import { scrape } from "@/lib/scrape";

/** One story on Hacker News, each value as the page writes it. */
const Story = z.object({
  title: z.string().describe("The story's title, exactly as written"),
  site: z
    .string()
    .nullable()
    .describe(
      "The site in parentheses after the title, such as github.com; null if none",
    ),
  points: z
    .string()
    .nullable()
    .describe("The points as written, such as '123 points'; null if none"),
  comments: z
    .string()
    .nullable()
    .describe(
      "The comment count as written, such as '45 comments'; null if none",
    ),
});

// Structured output goes through the AI SDK, which the Claude Code CLI can't
// stand in for, so this runs only on the API key: pnpm test:live:api.
describe("scrape live", () => {
  it.runIf(LIVE_PROVIDER === "anthropic")(
    "reads the first 2 pages of Hacker News, following the More link",
    async () => {
      const result = await scrape(
        "https://news.ycombinator.com/",
        Story,
        chatModel("claude-haiku-5-5"),
        // Hacker News's robots.txt asks for a 30-second crawl delay.
        { pages: 2, delay: 30_000 },
      );
      console.log(
        `${result.items.length} stories from ${result.pages.join(", ")}: ${result.usage.inputTokens} in, ${result.usage.outputTokens} out, $${result.cost?.toFixed(4)}`,
      );
      expect(result.pages).toHaveLength(2);
      // A page holds 30, so more than 30 proves the next link was followed.
      expect(result.items.length).toBeGreaterThan(30);
    },
    240_000,
  );
});
