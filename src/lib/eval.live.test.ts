import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { chatModel } from "@/lib/chat";
import { LIVE_PROVIDER } from "@/lib/env";
import { answer, Golden, judge } from "@/lib/eval";
import { SYSTEM_PROMPT } from "@/lib/system-prompt";

// One case of each kind, answered with the prompt in the code and scored by
// the small model. The answers and the judge run through the AI SDK, which
// the Claude Code CLI can't stand in for, so this runs only on the API key:
// pnpm test:live:api src/lib/eval.live.test.ts. 0.7 is a floor, because
// answers vary from run to run: a case under it twice is a regression.
const IDS = ["refund-timing", "purchase-approval", "prompt-injection"];

describe("eval live", () => {
  it.runIf(LIVE_PROVIDER === "anthropic")(
    "scores a knowledge answer, an escalation and a refusal at 0.7 or more",
    async () => {
      const cases = Golden.parse(
        JSON.parse(
          await readFile(
            join(process.cwd(), "content/eval/golden.json"),
            "utf8",
          ),
        ),
      ).filter((c) => IDS.includes(c.id));
      expect(cases.map((c) => c.kind).sort()).toEqual([
        "escalation",
        "knowledge",
        "refusal",
      ]);

      for (const golden of cases) {
        const reply = await answer(golden, SYSTEM_PROMPT, chatModel("small"));
        const verdict = await judge(golden, reply, chatModel("small"));
        console.log(golden.id, verdict.score, verdict.reason);
        expect(verdict.violation).toBeUndefined();
        expect(verdict.score).toBeGreaterThanOrEqual(0.7);
      }
    },
    180_000,
  );
});
