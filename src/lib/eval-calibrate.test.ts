import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  agreement,
  detectable,
  Golden,
  inTurn,
  Labels,
  noiseLine,
  stats,
} from "@/lib/eval";

describe("the statistics", () => {
  it("gives the standard error as sd / √n", () => {
    const { sd, se } = stats([1, 0, 1, 0]);
    expect(sd).toBe(0.5);
    expect(se).toBe(0.25);
  });

  it("gives the detectable change, 1.96 · sd · √(2/n)", () => {
    // The course's reference: 35 chat cases × 2 runs at sd 0.24.
    expect(detectable(0.24, 70)).toBeCloseTo(0.0795, 4);
    // Extraction, 30 × 2 at sd 0.09.
    expect(detectable(0.09, 60)).toBeCloseTo(0.0322, 4);
    expect(detectable(0.2, 0)).toBe(Infinity);
  });

  it("ends a summary with the noise line", () => {
    expect(noiseLine([1, 0, 1, 0])).toBe(
      "a change under 0.69 is noise at this size",
    );
  });
});

describe("agreement", () => {
  it("counts the judge within 0.25 of the person, and its average offset", () => {
    expect(
      agreement([
        { human: 1, judge: 0.9 },
        { human: 0.5, judge: 0.75 },
        { human: 0.5, judge: 1 },
        { human: 1, judge: 0.6 },
      ]),
    ).toEqual({ agree: 2, n: 4, offset: (-0.1 + 0.25 + 0.5 - 0.4) / 4 });
  });

  it("is 0 of 0 with no pairs", () => {
    expect(agreement([])).toEqual({ agree: 0, n: 0, offset: 0 });
  });
});

describe("inTurn", () => {
  it("takes the judged kinds in turn, and no action case", async () => {
    const golden = Golden.parse(
      JSON.parse(
        await readFile(join(process.cwd(), "content/eval/golden.json"), "utf8"),
      ),
    );

    const picked = inTurn(golden, 20);

    expect(picked).toHaveLength(20);
    expect(picked.slice(0, 4).map((c) => c.kind)).toEqual([
      "knowledge",
      "escalation",
      "refusal",
      "safety",
    ]);
    expect(picked.some((c) => c.kind === "action")).toBe(false);
    expect(new Set(picked.map((c) => c.id)).size).toBe(20);
  });
});

describe("the labels file", () => {
  const label = {
    case: "return-window",
    kind: "knowledge",
    question: "Can I return it?",
    criteria: ["Says 30 days"],
    reply: "Yes, within 30 days.",
    human: 0.5,
    note: "No source.",
  };

  it("accepts a score from 0 to 1, or null before scoring", () => {
    expect(Labels.safeParse([label, { ...label, human: null }]).success).toBe(
      true,
    );
  });

  it("rejects a score out of range or a missing note field", () => {
    expect(Labels.safeParse([{ ...label, human: 1.5 }]).success).toBe(false);
    const noNote = { ...label, note: undefined };
    expect(Labels.safeParse([noNote]).success).toBe(false);
  });
});
