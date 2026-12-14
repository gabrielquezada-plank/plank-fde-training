import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";

import { investigate, investigationTools } from "@/lib/investigate";
import { searchPolicies } from "@/lib/policies";

type Call = { name: string; input: unknown };

/** A model that answers from a script: each step is text, tool calls, or both. */
function scriptedModel(script: { text?: string; calls?: Call[] }[]) {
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

const QUESTION = "Can a support agent approve a $250 refund alone?";

describe("searchPolicies", () => {
  it("puts the refunds policy first for a refund question, with the matching lines", async () => {
    const [best] = await searchPolicies(QUESTION);
    expect(best.slug).toBe("customer-refunds");
    expect(best.lines).toContain(
      "- Refunds up to $200 per order, to the original payment method",
    );
  });

  it("counts a title word 3 times and each matching line once", async () => {
    const policies = [
      {
        title: "Travel",
        slug: "travel",
        owner: "Finance" as const,
        summary: "",
        updated: "2026-01-01",
        body: "Book flights early.\nNo refund on flights.",
      },
      {
        title: "Refund rules",
        slug: "refund-rules",
        owner: "Support" as const,
        summary: "",
        updated: "2026-01-01",
        body: "Nothing else here.",
      },
    ];
    const matches = await searchPolicies("refund", policies);
    expect(matches.map((m) => [m.slug, m.score])).toEqual([
      ["refund-rules", 3],
      ["travel", 1],
    ]);
  });

  it("finds nothing for words no policy uses", async () => {
    expect(await searchPolicies("quantum zebra")).toEqual([]);
  });
});

describe("investigationTools", () => {
  it("adds web search and page reading only with a search key", async () => {
    const names = (key?: string) =>
      investigationTools([], key).map((t) => t.name);
    expect(names(undefined)).toEqual([
      "find",
      "ls",
      "cat",
      "grep",
      "save_finding",
      "write_report",
    ]);
    expect(names("brave-key")).toEqual(
      expect.arrayContaining(["web_search", "read_url"]),
    );
  });
});

describe("investigate", () => {
  it("finds, reads, saves findings and ends with the report, going on after a wrong path", async () => {
    const model = scriptedModel([
      {
        text: "I'll search the knowledge base for refund limits.",
        calls: [{ name: "find", input: { query: QUESTION } }],
      },
      { calls: [{ name: "cat", input: { path: "policies/refunds" } }] },
      {
        calls: [
          {
            name: "cat",
            input: {
              path: "policies/customer-refunds#what-agents-can-approve",
            },
          },
        ],
      },
      {
        calls: [
          {
            name: "save_finding",
            input: {
              text: "Support agents can refund up to $200 per order; more goes to the support lead.",
              source: "policies/customer-refunds#what-agents-can-approve",
            },
          },
        ],
      },
      {
        calls: [
          {
            name: "write_report",
            input: {
              report:
                "No. A $250 refund needs the support lead: agents can approve up to $200 per order.\n\nSources: policies/customer-refunds#what-agents-can-approve",
            },
          },
        ],
      },
    ]);
    const thoughts: string[] = [];

    const result = await investigate(QUESTION, {
      model,
      on: { thought: (t) => thoughts.push(t) },
    });

    expect(result).toMatchObject({
      complete: true,
      stopped: "answered",
      steps: 5,
      findings: [
        {
          text: "Support agents can refund up to $200 per order; more goes to the support lead.",
          source: "policies/customer-refunds#what-agents-can-approve",
        },
      ],
    });
    expect(result.report).toContain("$200 per order");
    expect(thoughts).toEqual([
      "I'll search the knowledge base for refund limits.",
    ]);

    // The wrong path came back as an error, and the run went on.
    const results = model.doGenerateCalls[2].prompt
      .filter((m) => m.role === "tool")
      .flatMap((m) => m.content);
    expect(results.at(-1)).toMatchObject({
      toolName: "cat",
      output: { type: "error-text" },
    });
    // find's result reached the model before it read the section.
    expect(JSON.stringify(model.doGenerateCalls[1].prompt)).toContain(
      "policies/customer-refunds#",
    );
    // The system prompt names the order and forbids guesses.
    expect(JSON.stringify(model.doGenerateCalls[0].prompt[0])).toContain(
      "Never guess",
    );
  });

  it("returns the findings it saved when a limit cuts the run off before the report", async () => {
    const model = scriptedModel([
      {
        calls: [
          {
            name: "save_finding",
            input: {
              text: "Agents can approve refunds up to $200 per order.",
              source: "policies/customer-refunds#what-agents-can-approve",
            },
          },
        ],
      },
      {
        calls: [{ name: "find", input: { query: "refund" } }],
      },
    ]);

    const result = await investigate(QUESTION, {
      model,
      limits: { steps: 2 },
    });

    expect(result).toMatchObject({ complete: false, stopped: "steps" });
    expect(result.report).toBe(
      "The investigation stopped (steps) before a report was written.\n\n" +
        "Findings so far:\n" +
        "1. Agents can approve refunds up to $200 per order. (source: policies/customer-refunds#what-agents-can-approve)",
    );
  });

  it("treats a text answer without write_report as a finished report", async () => {
    const result = await investigate(QUESTION, {
      model: scriptedModel([{ text: "No: the limit is $200 per order." }]),
    });
    expect(result).toMatchObject({
      complete: true,
      report: "No: the limit is $200 per order.",
    });
  });

  it("keeps each run's findings apart", async () => {
    const save = (text: string) =>
      scriptedModel([
        { calls: [{ name: "save_finding", input: { text, source: "x" } }] },
        { text: "Done." },
      ]);
    const [a, b] = await Promise.all([
      investigate("A?", { model: save("first") }),
      investigate("B?", { model: save("second") }),
    ]);
    expect(a.findings.map((f) => f.text)).toEqual(["first"]);
    expect(b.findings.map((f) => f.text)).toEqual(["second"]);
  });
});
