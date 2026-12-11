import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it } from "vitest";

import { query } from "@/lib/db";
import { intake, triage, Triage } from "@/lib/intake";
import { listRequests } from "@/lib/requests";

/** A model that answers with the given triage, and records its prompt. */
function triageModel(value: unknown) {
  return new MockLanguageModelV4({
    doGenerate: async () => ({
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
    }),
  });
}

const PRINTER = {
  title: "Badge printer out of labels",
  body: "The lobby badge printer has had no labels since Monday.",
  team: "operations",
  priority: "high",
};

beforeEach(async () => {
  await query("delete from requests");
});

describe("Triage", () => {
  it("describes every field, so the routing rules live in the schema", () => {
    for (const field of Object.values(Triage.shape)) {
      expect(field.description).toBeTruthy();
    }
    expect(Triage.shape.team.description).toMatch(/vendors/);
  });
});

describe("triage", () => {
  it("sends the message and returns the model's triage", async () => {
    const model = triageModel(PRINTER);
    const result = await triage("Hi, the badge printer is out.", model);

    expect(result).toEqual(PRINTER);
    const prompt = JSON.stringify(model.doGenerateCalls[0].prompt);
    expect(prompt).toContain("the badge printer is out");
  });
});

describe("intake", () => {
  it("creates the request from the triage, body as details", async () => {
    const created = await intake("Hi, the printer...", triageModel(PRINTER));

    expect(created).toMatchObject({
      title: PRINTER.title,
      details: PRINTER.body,
      team: "operations",
      priority: "high",
      status: "open",
    });
    expect((await listRequests()).map((r) => r.id)).toEqual([created.id]);
  });

  it("stores nothing when the triage fails the request schema", async () => {
    const tooLong = { ...PRINTER, title: "x".repeat(121) };
    await expect(intake("A message.", triageModel(tooLong))).rejects.toThrow();
    await expect(
      intake("A message.", triageModel({ ...PRINTER, body: "  " })),
    ).rejects.toThrow();
    expect(await listRequests()).toEqual([]);
  });

  it("stores nothing when the model's answer isn't a triage", async () => {
    await expect(
      intake("A message.", triageModel({ ...PRINTER, team: "design" })),
    ).rejects.toThrow();
    expect(await listRequests()).toEqual([]);
  });
});
