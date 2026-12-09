import { describe, expect, it } from "vitest";

import type { Completion, Provider } from "@/lib/providers";
import { Session } from "@/lib/session";

/** A provider that replies with scripted text and records what it was sent. */
function fakeProvider(
  name: string,
  models: Provider["models"],
  reply: (completion: Completion) => string | Error,
) {
  const calls: Completion[] = [];
  const provider: Provider = {
    name,
    models,
    async stream(completion, events) {
      calls.push(structuredClone(completion));
      const text = reply(completion);
      if (text instanceof Error) throw text;
      for (const word of text.split(/(?<= )/)) events.text(word);
      return { inputTokens: 1_000, outputTokens: 100 };
    },
  };
  return { provider, calls };
}

const priced = [
  { id: "big", price: { input: 4, output: 20 } },
  { id: "small", price: { input: 0.1, output: 0.5 } },
];

describe("Session", () => {
  it("streams a reply and keeps both messages for the next turn", async () => {
    const { provider, calls } = fakeProvider("a", priced, (c) =>
      c.messages.length === 1 ? "Hello there" : "Still here",
    );
    const session = new Session(provider, "big", "Be brief.", {
      effort: "low",
    });

    const deltas: string[] = [];
    expect(await session.send("Hi", { text: (d) => deltas.push(d) })).toBe(
      "Hello there",
    );
    expect(deltas).toEqual(["Hello ", "there"]);
    await session.send("Again", { text: () => {} });

    expect(calls[1]).toEqual({
      model: "big",
      system: "Be brief.",
      effort: "low",
      messages: [
        { role: "user", content: "Hi" },
        { role: "assistant", content: "Hello there" },
        { role: "user", content: "Again" },
      ],
    });
    expect(session.history).toHaveLength(4);
  });

  it("leaves nothing in the history when a turn fails", async () => {
    let fail = false;
    const { provider } = fakeProvider("a", priced, () =>
      fail ? new Error("overloaded") : "Fine",
    );
    const session = new Session(provider, "big", "");
    await session.send("One", { text: () => {} });

    fail = true;
    await expect(session.send("Two", { text: () => {} })).rejects.toThrow(
      "overloaded",
    );
    expect(session.history.map((m) => m.content)).toEqual(["One", "Fine"]);
    expect(session.turns).toHaveLength(1);
  });

  it("switches models mid-conversation and prices each turn by its model", async () => {
    const first = fakeProvider("a", priced, () => "One");
    const second = fakeProvider("b", [{ id: "other" }], () => "Two");
    const session = new Session(first.provider, "big", "");

    await session.send("Q1", { text: () => {} });
    session.use(first.provider, "small");
    await session.send("Q2", { text: () => {} });
    session.use(second.provider, "other");
    await session.send("Q3", { text: () => {} });

    // The switched model sees the whole conversation.
    expect(second.calls[0].model).toBe("other");
    expect(second.calls[0].messages).toHaveLength(5);

    const cost = session.cost();
    expect(cost.inputTokens).toBe(3_000);
    expect(cost.outputTokens).toBe(300);
    // big: 1,000 × $4 + 100 × $20 per million; small: 1,000 × $0.10 + 100 × $0.50.
    expect(cost.dollars).toBeCloseTo(0.006 + 0.00015, 10);
    expect(cost.unpriced).toEqual(["other"]);
  });

  it("counts a model id that is not on the list as unpriced", async () => {
    const { provider } = fakeProvider("a", priced, () => "Ok");
    const session = new Session(provider, "made-up-model", "");
    await session.send("Hi", { text: () => {} });
    expect(session.cost()).toMatchObject({
      dollars: 0,
      unpriced: ["made-up-model"],
    });
  });

  it("records calls made on its behalf", () => {
    const { provider } = fakeProvider("a", priced, () => "");
    const session = new Session(provider, "big", "");
    session.record("small", { inputTokens: 2_000, outputTokens: 0 });
    expect(session.cost().dollars).toBeCloseTo(0.0002, 10);
  });

  it("prices a recorded call by the provider that answered it", () => {
    const current = fakeProvider("a", [{ id: "shared" }], () => "");
    const other = fakeProvider(
      "b",
      [{ id: "shared", price: { input: 1, output: 0 } }],
      () => "",
    );
    const session = new Session(current.provider, "shared", "");
    session.record(
      "shared",
      { inputTokens: 1_000_000, outputTokens: 0 },
      other.provider,
    );
    expect(session.cost()).toMatchObject({ dollars: 1, unpriced: [] });
  });
});
