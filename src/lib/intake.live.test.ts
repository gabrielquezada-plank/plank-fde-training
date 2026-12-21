import { describe, expect, it } from "vitest";

import { modelFor } from "@/lib/routing";
import { LIVE_PROVIDER } from "@/lib/env";
import { triage } from "@/lib/intake";

// Triage runs through the AI SDK, which the Claude Code CLI cannot stand in
// for, so this runs only on the API key: pnpm test:live:api.
describe("triage live", () => {
  it.runIf(LIVE_PROVIDER === "anthropic")(
    "sends a printer message to operations, with a title naming the printer",
    async () => {
      const result = await triage(
        "Hi all, the badge printer at the front desk is out of labels again, so visitors are getting handwritten badges. Can someone order more? Thanks, Ana",
        modelFor("triage"),
      );
      console.log(result);
      expect(result.team).toBe("operations");
      expect(["high", "normal"]).toContain(result.priority);
      expect(result.title).toMatch(/printer|label/i);
    },
  );
});
