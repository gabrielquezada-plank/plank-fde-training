import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it } from "vitest";

import { query } from "@/lib/db";
import {
  extractMemories,
  forget,
  forgetAll,
  listMemories,
  memoryNote,
  remember,
} from "@/lib/memory";

beforeEach(async () => {
  await query("delete from memories");
});

describe("the memories table", () => {
  it("keeps each visitor's facts apart", async () => {
    await remember("ana", [
      { kind: "people", text: "The person runs the support team." },
    ]);
    await remember("ana", [
      { kind: "preference", text: "The person prefers short answers." },
    ]);
    await remember("bo", [
      { kind: "case", text: "The person handles order 4411." },
    ]);

    // Facts saved in the same instant share a timestamp, so order is not checked.
    expect((await listMemories("ana")).map((m) => m.text).sort()).toEqual([
      "The person prefers short answers.",
      "The person runs the support team.",
    ]);
    expect(await listMemories("bo")).toHaveLength(1);
    expect(await listMemories("nobody")).toEqual([]);
  });

  it("stores the same sentence twice as one memory, whatever its kind", async () => {
    const text = "The person prefers short answers.";
    expect(await remember("ana", [{ kind: "preference", text }])).toBe(1);
    expect(await remember("ana", [{ kind: "case", text }])).toBe(0);
    expect(await listMemories("ana")).toMatchObject([
      { kind: "preference", text },
    ]);
  });

  it("forgets one memory only for its own visitor", async () => {
    await remember("ana", [
      { kind: "case", text: "The person handles order 4411." },
    ]);
    const [memory] = await listMemories("ana");

    expect(await forget("bo", memory.id)).toBe(false);
    expect(await forget("ana", "not-a-uuid")).toBe(false);
    expect(await listMemories("ana")).toHaveLength(1);

    expect(await forget("ana", memory.id)).toBe(true);
    expect(await listMemories("ana")).toEqual([]);
  });

  it("forgets everything for one visitor and nobody else", async () => {
    await remember("ana", [
      { kind: "case", text: "A." },
      { kind: "people", text: "B." },
    ]);
    await remember("bo", [{ kind: "case", text: "C." }]);

    expect(await forgetAll("ana")).toBe(2);
    expect(await listMemories("ana")).toEqual([]);
    expect(await listMemories("bo")).toHaveLength(1);
  });
});

describe("memoryNote", () => {
  it("is empty when nothing is kept", () => {
    expect(memoryNote([])).toBe("");
  });

  it("carries only the 30 most recent facts", () => {
    const memories = Array.from({ length: 40 }, (_, i) => ({
      text: `Fact ${i}.`,
    }));
    const note = memoryNote(memories);
    expect(note).not.toContain("- Fact 9.");
    expect(note).toContain("- Fact 10.");
    expect(note).toContain("- Fact 39.");
    expect(note.split("\n- ")).toHaveLength(31);
  });

  it("lists each fact for the system prompt", () => {
    const note = memoryNote([
      { text: "The person runs the support team." },
      { text: "The person prefers short answers." },
    ]);
    expect(note).toContain("earlier conversations");
    expect(note).toContain("- The person runs the support team.");
    expect(note).toContain("- The person prefers short answers.");
  });
});

/** A model that answers with this JSON as text, as Output.object expects. */
function jsonModel(value: unknown) {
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

describe("extractMemories", () => {
  it("returns the model's facts, with the exchange as the prompt and the known facts in the instructions", async () => {
    const model = jsonModel({
      memories: [
        { kind: "people", text: "The person runs the support team." },
        { kind: "preference", text: "The person prefers short answers." },
      ],
    });

    const facts = await extractMemories(
      model,
      {
        user: "I run the support team and I prefer short answers.",
        assistant: "Noted.",
      },
      [{ text: "The person works in Lisbon." }],
    );

    expect(facts).toEqual([
      { kind: "people", text: "The person runs the support team." },
      { kind: "preference", text: "The person prefers short answers." },
    ]);
    const [system, user] = model.doGenerateCalls[0].prompt;
    expect(system.role).toBe("system");
    expect(JSON.stringify(system.content)).toContain(
      "The person works in Lisbon.",
    );
    expect(JSON.stringify(system.content)).toContain("the person");
    expect(JSON.stringify(user.content)).toContain("I run the support team");
  });

  it("rejects more than 3 facts", async () => {
    const fact = { kind: "case", text: "The person handles a case." };
    await expect(
      extractMemories(
        jsonModel({ memories: [fact, fact, fact, fact] }),
        { user: "hi", assistant: "hello" },
        [],
      ),
    ).rejects.toThrow();
  });
});
