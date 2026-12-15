import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it } from "vitest";

import { query } from "@/lib/db";
import { listRequests } from "@/lib/requests";
import { voiceTurn } from "@/lib/voice";
import type { Turn } from "@/lib/voice-model";

/** A model that answers each call with the next of the given JSON values. */
function scripted(...replies: unknown[]) {
  const calls: { system?: string; roles: string[] }[] = [];
  let index = 0;
  const model = new MockLanguageModelV4({
    doGenerate: async ({ prompt }) => {
      calls.push({
        system: prompt.find((m) => m.role === "system")?.content as string,
        roles: prompt.filter((m) => m.role !== "system").map((m) => m.role),
      });
      const value = replies[Math.min(index++, replies.length - 1)];
      return {
        content: [{ type: "text", text: JSON.stringify(value) }],
        finishReason: { unified: "stop", raw: undefined },
        usage: {
          inputTokens: {
            total: 5,
            noCache: 5,
            cacheRead: undefined,
            cacheWrite: undefined,
          },
          outputTokens: { total: 5, text: 5, reasoning: undefined },
        },
        warnings: [],
      };
    },
  });
  return { model, calls };
}

const REPORT: Turn = {
  role: "caller",
  text: "Hi, this is Dana from the receiving dock. The badge printer in the warehouse stopped working this morning.",
};
const TRIAGE = {
  title: "Fix badge printer at warehouse receiving dock",
  body: "The warehouse badge printer stopped this morning; six new starters wait for badges.",
  team: "operations",
  priority: "high",
};

beforeEach(async () => {
  await query("delete from requests");
});

describe("voiceTurn", () => {
  it("asks a question first, then files the request and names its team and title", async () => {
    const { model, calls } = scripted(
      { say: "Sorry to hear that. Who is affected?", done: false },
      { say: "Thanks, Dana. I'm filing it as urgent.", done: true },
      TRIAGE,
    );

    const first = await voiceTurn([REPORT], model);
    expect(first).toEqual({ say: "Sorry to hear that. Who is affected?" });
    expect(await listRequests()).toEqual([]);

    const second = await voiceTurn(
      [
        REPORT,
        { role: "workbot", text: first.say },
        {
          role: "caller",
          text: "Six new starters are waiting for badges, so it is urgent.",
        },
      ],
      model,
    );

    expect(second.say).toBe(
      `Thanks, Dana. I'm filing it as urgent. It is with the operations team as "${TRIAGE.title}".`,
    );
    expect(second.request).toMatchObject({
      title: TRIAGE.title,
      team: "operations",
      priority: "high",
      status: "open",
    });
    expect((await listRequests()).map((r) => r.id)).toEqual([
      second.request?.id,
    ]);
    // The caller's turns go in as user messages and WorkBot's as assistant.
    expect(calls[1].roles).toEqual(["user", "assistant", "user"]);
  });

  it("files after 2 questions, even when the model would ask a third", async () => {
    const { model, calls } = scripted(
      { say: "And which printer model is it?", done: false },
      TRIAGE,
    );
    const turns: Turn[] = [
      REPORT,
      { role: "workbot", text: "Who is affected?" },
      { role: "caller", text: "Six new starters." },
      { role: "workbot", text: "Is it urgent?" },
      { role: "caller", text: "Yes, today." },
    ];

    const reply = await voiceTurn(turns, model);

    expect(calls[0].system).toMatch(/set done to true now/);
    expect(reply.request?.title).toBe(TRIAGE.title);
    // A question can't close the call, so the filing line stands alone.
    expect(reply.say).toBe(
      `Thanks, I've filed it. It is with the operations team as "${TRIAGE.title}".`,
    );
  });

  it("keeps a question within 300 characters", async () => {
    const { model } = scripted({ say: `${"word ".repeat(100)}?`, done: false });
    const { say } = await voiceTurn([REPORT], model);
    expect(say.length).toBeLessThanOrEqual(300);
    expect(say.endsWith("…")).toBe(true);
  });
});
