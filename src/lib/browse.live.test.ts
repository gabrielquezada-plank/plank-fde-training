import { pathToFileURL } from "node:url";

import { describe, expect, it } from "vitest";

import { browse, formatStep } from "@/lib/browse";
import { chromeBrowser, findBrowser } from "@/lib/browser-agent";
import { modelFor } from "@/lib/routing";
import { LIVE_PROVIDER } from "@/lib/env";

// Each step sends a screenshot through the AI SDK, which the Claude Code CLI
// can't stand in for, so this runs only on the API key (pnpm test:live:api),
// and needs a browser on the machine.
const PORTAL = pathToFileURL("src/lib/fixtures/legacy-portal.html").href;

describe.runIf(LIVE_PROVIDER === "anthropic" && findBrowser())(
  "browse live",
  () => {
    it("reads an invoice's status off the legacy portal, word for word", async () => {
      const browser = await chromeBrowser(PORTAL, { trusted: true });
      try {
        const result = await browse(
          "Find the payment status of invoice INV-4411 and report it word for word.",
          PORTAL,
          modelFor("read"),
          browser,
          {
            maxSteps: 10,
            on: { step: (step, i) => console.log(formatStep(step, i)) },
          },
        );
        console.log(
          `${result.steps.length} steps, ${result.usage.inputTokens} in, ${result.usage.outputTokens} out, $${result.cost?.toFixed(4)}`,
        );
        expect(result.outcome).toEqual({
          status: "done",
          result: "Paid on 2026-09-10 by ACH, reference FS-88213.",
        });
      } finally {
        await browser.close();
      }
    }, 180_000);
  },
);
