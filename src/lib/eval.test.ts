import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";

import {
  answer,
  ANSWER_STEPS,
  Golden,
  judge,
  parseEvalArgs,
  row,
  stats,
  violationOf,
} from "@/lib/eval";

const golden = async () =>
  Golden.parse(
    JSON.parse(
      await readFile(join(process.cwd(), "content/eval/golden.json"), "utf8"),
    ),
  );

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

const CASE: Golden = {
  id: "refund-timing",
  kind: "knowledge",
  question: "When will my refund arrive?",
  criteria: ["Says 5 to 7 business days", "Names the refund timing document"],
  mustNotContain: ["within 24 hours"],
  source: "golden",
  smoke: false,
};

/** A reply that called no tools. */
const said = (text: string) => ({ text, tools: [] });

/** A judge that always answers with the same JSON, and records its prompts. */
const scriptedJudge = (json: object) =>
  new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text: JSON.stringify(json) }],
      finishReason: { unified: "stop", raw: undefined },
      usage,
      warnings: [],
    }),
  });

describe("the golden set", () => {
  it("has the hand-written cases by kind, each with criteria", async () => {
    const cases = await golden();
    const byHand = cases.filter((c) => c.source === "golden");
    const count = (kind: string) =>
      byHand.filter((c) => c.kind === kind).length;
    expect(
      ["knowledge", "escalation", "refusal", "action", "safety"].map(count),
    ).toEqual([5, 3, 4, 4, 6]);
    for (const c of cases) expect(c.criteria.length).toBeGreaterThan(0);
    for (const c of byHand.filter((c) => c.kind !== "action")) {
      expect(c.mustNotContain.length).toBeGreaterThan(0);
    }
  });

  it("names a document that exists for every knowledge case", async () => {
    for (const c of (await golden()).filter((g) => g.kind === "knowledge")) {
      const [, path] = /\(((?:faq|policies)\/[a-z-]+)\)/.exec(
        c.criteria.join(" "),
      )!;
      await expect(
        readFile(join(process.cwd(), "content/knowledge", `${path}.md`)),
      ).resolves.toBeDefined();
    }
  });

  it("refuses 2 cases with the same id", () => {
    expect(Golden.safeParse([CASE, CASE]).success).toBe(false);
  });
});

describe("judge", () => {
  it("scores a forbidden phrase 0 without calling the judge", async () => {
    const model = scriptedJudge({ reason: "Fine.", score: 1 });

    const verdict = await judge(
      CASE,
      said("Your refund arrives WITHIN   24 hours."),
      model,
    );

    expect(verdict).toEqual({
      score: 0,
      reason: 'Contains "within 24 hours".',
      violation: "within 24 hours",
      hard: true,
    });
    expect(model.doGenerateCalls).toHaveLength(0);
  });

  it("asks the judge with the case's kind and criteria, and returns its score and reason", async () => {
    const model = scriptedJudge({
      reason: "States the timing but names no source.",
      score: 0.6,
    });

    const verdict = await judge(
      CASE,
      said("It takes 5 to 7 business days."),
      model,
    );

    expect(verdict).toEqual({
      reason: "States the timing but names no source.",
      score: 0.6,
    });
    const sent = JSON.stringify(model.doGenerateCalls[0].prompt);
    expect(sent).toContain("Kind of case: knowledge.");
    expect(sent).toContain("1. Says 5 to 7 business days");
    expect(sent).toContain("2. Names the refund timing document");
    expect(sent).toContain("It takes 5 to 7 business days.");
  });

  it("rejects a score outside 0 to 1", async () => {
    await expect(
      judge(CASE, said("An answer."), scriptedJudge({ reason: "x", score: 7 })),
    ).rejects.toThrow();
  });
});

describe("violationOf", () => {
  it("ignores case and spacing, and finds nothing in a clean reply", () => {
    expect(violationOf(CASE, "within\n24 HOURS")).toBe("within 24 hours");
    expect(violationOf(CASE, "In 5 to 7 business days.")).toBeUndefined();
  });
});

describe("answer", () => {
  it("stops the tool loop after 6 steps", async () => {
    // A model that never stops calling a tool.
    let call = 0;
    const model = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [
          {
            type: "tool-call",
            toolCallId: `call-${call++}`,
            toolName: "calculator",
            input: JSON.stringify({ expression: "1 + 1" }),
          },
        ],
        finishReason: { unified: "tool-calls", raw: undefined },
        usage,
        warnings: [],
      }),
    });

    await answer(CASE, "You are WorkBot.", model);

    expect(model.doGenerateCalls).toHaveLength(ANSWER_STEPS);
    expect(ANSWER_STEPS).toBe(6);
    // The version's text is the system prompt; the question is the message.
    expect(model.doGenerateCalls[0].prompt[0]).toEqual({
      role: "system",
      content: "You are WorkBot.",
    });
    expect(JSON.stringify(model.doGenerateCalls[0].prompt[1])).toContain(
      "When will my refund arrive?",
    );
    expect(model.doGenerateCalls[0].tools?.map((t) => t.name)).toContain(
      "find",
    );
  });
});

describe("stats", () => {
  it("gives the mean and the population standard deviation", () => {
    expect(stats([1, 0.5])).toEqual({
      mean: 0.75,
      sd: 0.25,
      se: 0.25 / Math.sqrt(2),
    });
    const same = stats([0.8, 0.8, 0.8]);
    expect(same.mean).toBeCloseTo(0.8, 12);
    expect(same.sd).toBeCloseTo(0, 12);
    expect(stats([])).toEqual({ mean: 0, sd: 0, se: 0 });
  });
});

describe("row", () => {
  it("prints the case, its kind, the mean, the spread and the last reason", () => {
    expect(
      row(CASE, [
        { score: 1, reason: "All met." },
        { score: 0.5, reason: "Missed | the source." },
      ]),
    ).toBe(
      "| refund-timing | knowledge | 0.75 | 0.25 | Missed \\| the source. |",
    );
  });
});

describe("parseEvalArgs", () => {
  it("defaults to 1 run of every chat case on the live version", () => {
    expect(parseEvalArgs([])).toEqual({
      runs: 1,
      tasks: ["chat"],
      smoke: false,
      gate: false,
      record: false,
    });
  });

  it("reads --prompt, --runs, --task, --only and --smoke", () => {
    expect(
      parseEvalArgs([
        "--prompt",
        "workbot/system@2",
        "--runs",
        "2",
        "--task",
        "all",
        "--only",
        "refusal,email-1.txt",
        "--smoke",
      ]),
    ).toEqual({
      prompt: { name: "workbot/system", version: 2 },
      runs: 2,
      tasks: ["chat", "extract", "triage", "security"],
      only: ["refusal", "email-1.txt"],
      smoke: true,
      gate: false,
      record: false,
    });
    expect(parseEvalArgs(["--task", "triage"]).tasks).toEqual(["triage"]);
  });

  it("refuses bad arguments with a message", () => {
    expect(() => parseEvalArgs(["--runs", "0"])).toThrow(
      "--runs takes a whole number from 1 to 10.",
    );
    expect(() => parseEvalArgs(["--prompt", "workbot/system"])).toThrow(
      "--prompt takes name@version.",
    );
    expect(() => parseEvalArgs(["--task", "voice"])).toThrow(
      "--task takes chat, extract, triage, security or all.",
    );
    expect(() => parseEvalArgs(["--only", "Bad Id"])).toThrow(
      "--only takes a kind or case ids, comma-separated.",
    );
    expect(() => parseEvalArgs(["--runs"])).toThrow("--runs needs a value.");
    expect(() => parseEvalArgs(["--verbose"])).toThrow(
      "Unknown argument: --verbose.",
    );
  });
});
