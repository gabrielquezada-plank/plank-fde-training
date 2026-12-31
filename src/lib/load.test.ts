import { describe, expect, it } from "vitest";

import { type Outcome, percentile, plan, tally } from "@/lib/load";

const total = (scale?: number) =>
  plan(scale).reduce((sum, { good, broken }) => sum + good + broken, 0);

/** A run where everything went as it should. */
const clean = (): Outcome[] =>
  plan(0.04).flatMap(({ name, good, broken }) =>
    Array.from({ length: good + broken }, (_, i) => ({
      sender: name,
      broken: i >= good,
      status: i >= good ? "failed" : i ? "stored" : "awaiting_review",
      seconds: name === "noisy" ? 10 + i : 1 + i,
      letters: i >= good ? 1 : 0,
    })),
  );
const problems = (outcomes: Outcome[]) => tally(plan(0.04), outcomes).problems;

describe("plan", () => {
  it("is 500 documents, 100 of them broken, or a share of that", () => {
    expect(total()).toBe(500);
    expect(plan()[0]).toEqual({ name: "noisy", good: 200, broken: 100 });
    expect(total(0.04)).toBe(20);
  });
});

describe("percentile", () => {
  it("takes the nearest rank", () => {
    expect(percentile([4, 1, 3, 2], 0.5)).toBe(2);
    expect(percentile([4, 1, 3, 2], 0.95)).toBe(4);
  });
});

describe("tally", () => {
  it("counts each sender, and finds nothing wrong in a clean run", () => {
    const { table, problems } = tally(plan(0.04), clean());
    expect(problems).toEqual([]);
    expect(table).toContain(
      "| noisy | 12 | 7 | 1 | 4 | 4 | 15.0 | 21.0 | 21.0 |",
    );
    expect(table).toContain("| a | 2 | 1 | 1 | 0 | 0 | 1.0 | 2.0 | 2.0 |");
  });

  it.each<[string, (outcomes: Outcome[]) => void]>([
    ["noisy: 1 lost", (o) => o.shift()],
    ["noisy: 1 unfinished", (o) => (o[0].status = "received")],
    ["noisy: 1 good documents failed", (o) => (o[0].status = "failed")],
    ["noisy: 1 broken documents were read", (o) => (o[11].status = "stored")],
    ["noisy: 1 documents without exactly", (o) => (o[11].letters = 2)],
    ["d: waited as long", (o) => (o.at(-1)!.seconds = 30)],
  ])("says so when %s", (message, change) => {
    const outcomes = clean();
    change(outcomes);
    expect(problems(outcomes)).toEqual([expect.stringContaining(message)]);
  });
});
