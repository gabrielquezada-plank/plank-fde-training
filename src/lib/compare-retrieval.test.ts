import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";

import { asOperator } from "@/lib/caller";
import {
  compareRetrieval as compareAs,
  formatPair,
  formatSummary,
  grade,
  QUESTIONS,
  TOP_K,
  type ComparisonQuestion,
} from "@/lib/compare-retrieval";
import { chunksOf, readKnowledge } from "@/lib/knowledge";

/** As the command runs it: the tools refuse a caller without a role. */
const compareRetrieval: typeof compareAs = (...args) =>
  asOperator(() => compareAs(...args));

type Step = { text?: string; calls?: { name: string; input: unknown }[] };

/**
 * A model that answers from a script, one step per call, and reports 100
 * input and 20 output tokens a call. It records each call's prompt.
 */
function scriptedModel(script: Step[]) {
  let step = 0;
  return new MockLanguageModelV4({
    modelId: "claude-haiku-5-5",
    doGenerate: async () => {
      const next = script[Math.min(step++, script.length - 1)];
      const calls = next.calls ?? [];
      return {
        content: [
          ...(next.text ? [{ type: "text" as const, text: next.text }] : []),
          ...calls.map((call, i) => ({
            type: "tool-call" as const,
            toolCallId: `call-${step}-${i}`,
            toolName: call.name,
            input: JSON.stringify(call.input),
          })),
        ],
        finishReason: {
          unified: calls.length ? ("tool-calls" as const) : ("stop" as const),
          raw: undefined,
        },
        usage: {
          inputTokens: {
            total: 100,
            noCache: 100,
            cacheRead: undefined,
            cacheWrite: undefined,
          },
          outputTokens: { total: 20, text: 20, reasoning: undefined },
        },
        warnings: [],
      };
    },
  });
}

const REFUNDS = QUESTIONS[0];
const SECTION = "policies/customer-refunds#what-agents-can-approve";

describe("QUESTIONS", () => {
  it("has 10 questions across the 3 kinds", () => {
    expect(QUESTIONS).toHaveLength(10);
    const kinds = QUESTIONS.map((q) => q.kind);
    expect(kinds.filter((k) => k === "one section")).toHaveLength(3);
    expect(kinds.filter((k) => k === "two documents")).toHaveLength(3);
    expect(kinds.filter((k) => k === "unnamed heading")).toHaveLength(4);
    for (const q of QUESTIONS.filter((q) => q.kind === "two documents")) {
      const docs = new Set(
        q.facts.flatMap((f) => f.sources.map((s) => s.split("#")[0])),
      );
      expect(docs.size, q.question).toBeGreaterThanOrEqual(2);
    }
  });

  it("names only real sections, each of which states its fact", async () => {
    const chunks = new Map(
      (await readKnowledge()).flatMap(chunksOf).map((c) => [c.id, c]),
    );
    for (const q of QUESTIONS) {
      for (const f of q.facts) {
        // At least one source states the fact; every source exists.
        expect(
          f.sources.some((s) =>
            f.pattern.test(`${chunks.get(s)?.heading} ${chunks.get(s)?.text}`),
          ),
          `${q.question}: ${f.fact}`,
        ).toBe(true);
        for (const s of f.sources) expect(chunks.has(s), s).toBe(true);
      }
    }
  });
});

describe("grade", () => {
  it("is correct only when the answer states every fact and cites its section", () => {
    expect(
      grade(`Up to $200 per order.\nSources: ${SECTION}`, REFUNDS),
    ).toEqual({
      correct: true,
      reason: "states and cites every fact",
    });
    expect(grade("Up to $200 per order.", REFUNDS)).toEqual({
      correct: false,
      reason: `states $200 per order but doesn't cite ${SECTION} or manuals/handling-a-refund-request#refunds-a-support-agent-can-approve-alone`,
    });
    expect(grade(`Up to $300.\nSources: ${SECTION}`, REFUNDS)).toEqual({
      correct: false,
      reason: "doesn't state $200 per order",
    });
  });

  it("needs both facts of a question that spans 2 documents", () => {
    const twoDocs = QUESTIONS[3] as ComparisonQuestion;
    const half =
      "The support lead approves it. [policies/customer-refunds#needs-the-support-lead]";
    expect(grade(half, twoDocs).correct).toBe(false);
    expect(
      grade(
        `${half} It arrives in 5 to 7 business days. [faq/refund-timing#how-long-a-refund-takes]`,
        twoDocs,
      ).correct,
    ).toBe(true);
  });
});

describe("compareRetrieval", () => {
  it("answers each question with top-5 in one call and with the agent, graded, with tokens", async () => {
    const model = scriptedModel([
      // Top-5: one call.
      { text: `Up to $200 per order.\nSources: ${SECTION}` },
      // The agent: find, cat, save a finding, write the report.
      { calls: [{ name: "find", input: { query: "refund limit" } }] },
      { calls: [{ name: "cat", input: { path: SECTION } }] },
      {
        calls: [
          {
            name: "save_finding",
            input: { text: "Agents refund up to $200.", source: SECTION },
          },
        ],
      },
      {
        calls: [
          {
            name: "write_report",
            input: { report: "Agents can refund up to $200 per order." },
          },
        ],
      },
    ]);
    const seen: number[] = [];

    const [pair] = await compareRetrieval(model, {
      questions: [REFUNDS],
      on: { pair: (_, i) => seen.push(i) },
    });

    expect(seen).toEqual([0]);
    expect(pair.mode).toBe("words");
    expect(pair.topFive).toMatchObject({
      correct: true,
      calls: 1,
      usage: { inputTokens: 100, outputTokens: 20 },
    });
    // The top-5 call got the 5 best chunks with their paths.
    const prompt = JSON.stringify(model.doGenerateCalls[0].prompt);
    expect(prompt.match(/\[[a-z]+\/[a-z0-9-]+#[a-z0-9-]+\]/g)).toHaveLength(
      TOP_K,
    );
    expect(prompt).toContain(SECTION);

    // The agent's citation comes from its finding's source.
    expect(pair.agent).toMatchObject({
      correct: true,
      calls: 4,
      usage: { inputTokens: 400, outputTokens: 80 },
    });
    expect(pair.agent.text).toContain(`Findings' sources: ${SECTION}`);
    expect(pair.agent.cost).toBeGreaterThan(pair.topFive.cost ?? 0);

    expect(formatPair(pair, 0)).toMatch(
      /^1\. How much can[\s\S]*Top-5 \(find by words\): CORRECT, 120 tokens[\s\S]*Analyst: CORRECT, 480 tokens \(400 in, 80 out\), 4 calls/,
    );
    // Each row ends with both columns' dollars.
    expect(formatPair(pair, 0).split("\n").at(-1)).toMatch(
      /^Dollars: Top-5 (\$\d+\.\d{4}|price unknown) · Analyst (\$\d+\.\d{4}|price unknown)$/,
    );
    expect(formatSummary([pair])).toContain(
      "The analyst used 4.0× the tokens.",
    );
  });

  it("lists the questions one approach got wrong", async () => {
    const model = scriptedModel([
      { text: "The sections don't say." },
      {
        calls: [
          {
            name: "write_report",
            input: { report: `Up to $200 per order. Sources: ${SECTION}` },
          },
        ],
      },
    ]);
    const pairs = await compareRetrieval(model, { questions: [REFUNDS] });
    expect(formatSummary(pairs)).toContain(
      "Wrong answers:\n- 1. Top-5 wrong: doesn't state $200 per order",
    );
    expect(formatSummary(pairs)).toMatch(
      /^Top-5: 0\/1 correct[\s\S]*Analyst: 1\/1 correct/,
    );
  });
});
