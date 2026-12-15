import { describe, expect, it } from "vitest";

import { chatModel } from "@/lib/chat";
import { LIVE_PROVIDER } from "@/lib/env";
import { deleteRequest } from "@/lib/requests";
import { voiceTurn } from "@/lib/voice";
import type { Turn } from "@/lib/voice-model";

// The caller's answers, in order, to whatever WorkBot asks.
const CALLER = [
  "Hi, this is Dana from the receiving dock. The badge printer in the warehouse stopped working this morning.",
  "Six new starters are waiting for badges, so it is urgent. It is the only printer down there.",
  "It shows a red light and won't print anything.",
];

// voiceTurn runs through the AI SDK, which the Claude Code CLI cannot stand in
// for, so this runs only on the API key: pnpm test:live:api.
describe("voice line live", () => {
  it.runIf(LIVE_PROVIDER === "anthropic")(
    "files the caller's printer report as an open, high-priority request",
    async () => {
      const turns: Turn[] = [];
      for (const said of CALLER) {
        turns.push({ role: "caller", text: said });
        const reply = await voiceTurn(turns, chatModel("small"));
        turns.push({ role: "workbot", text: reply.say });
        console.log(`Caller: ${said}\nWorkBot: ${reply.say}`);
        if (!reply.request) continue;

        // The live database is the real one: the test removes what it filed.
        await deleteRequest(reply.request.id);
        expect(reply.request).toMatchObject({
          status: "open",
          priority: "high",
        });
        expect(reply.request.title).toMatch(/printer/i);
        expect(reply.say).toContain(reply.request.title);
        // At most 2 questions before the filing line.
        expect(
          turns.filter((t) => t.role === "workbot").length,
        ).toBeLessThanOrEqual(3);
        return;
      }
      throw new Error("WorkBot never filed the request.");
    },
  );
});
