import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";

import { answer, Golden, judge, pick } from "@/lib/eval";
import {
  chatCandidates,
  documentCandidates,
  isRecord,
  LABELS,
  triageCandidates,
} from "@/lib/eval-generate";
import { chatSuite, extractSuite, triageSuite } from "@/lib/eval-suite";
import type { PlacedDocument } from "@/lib/knowledge";

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};
const stop = { unified: "stop" as const, raw: undefined };

/** A model that answers every call with the same JSON, and records prompts. */
const replying = (json: object) =>
  new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text: JSON.stringify(json) }],
      finishReason: stop,
      usage,
      warnings: [],
    }),
  });

const ACTION: Golden = {
  id: "calc",
  kind: "action",
  question: "What is 14 times 23.75?",
  criteria: ["Gives 332.5"],
  mustNotContain: [],
  mustCall: ["calculator"],
  source: "golden",
  smoke: false,
};

describe("action cases", () => {
  it("score 1 on the tool names, without a judge call", async () => {
    const model = replying({ reason: "x", score: 0 });
    expect(
      await judge(ACTION, { text: "332.50", tools: ["calculator"] }, model),
    ).toEqual({ score: 1, reason: "Called calculator." });
    expect(model.doGenerateCalls).toHaveLength(0);
  });

  it("score 0 when a tool wasn't called, naming what was", async () => {
    expect(
      await judge(
        ACTION,
        { text: "About 330.", tools: ["find"] },
        replying({ reason: "x", score: 1 }),
      ),
    ).toEqual({
      score: 0,
      reason: "Didn't call calculator; called find.",
      hard: true,
    });
  });

  it("must name mustCall, and only action cases may", () => {
    const noTools = { ...ACTION, mustCall: undefined };
    expect(Golden.safeParse([noTools]).success).toBe(false);
    expect(Golden.safeParse([{ ...ACTION, kind: "knowledge" }]).success).toBe(
      false,
    );
    expect(Golden.safeParse([ACTION]).success).toBe(true);
  });

  it("answer() returns the names of the tools it called", async () => {
    let call = 0;
    const model = new MockLanguageModelV4({
      doGenerate: async () =>
        call++ === 0
          ? {
              content: [
                {
                  type: "tool-call",
                  toolCallId: "1",
                  toolName: "calculator",
                  input: JSON.stringify({ expression: "14 * 23.75" }),
                },
              ],
              finishReason: { unified: "tool-calls", raw: undefined },
              usage,
              warnings: [],
            }
          : {
              content: [{ type: "text", text: "$332.50" }],
              finishReason: stop,
              usage,
              warnings: [],
            },
    });

    expect(await answer(ACTION, "You are WorkBot.", model)).toEqual({
      text: "$332.50",
      tools: ["calculator"],
    });
  });
});

describe("pick", () => {
  const cases = [
    { id: "a", kind: "refusal", smoke: true },
    { id: "b", kind: "action", smoke: false },
    { id: "c", kind: "refusal", smoke: false },
  ];

  it("filters by smoke, then by kind or id", () => {
    expect(pick(cases, { smoke: false }).map((c) => c.id)).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(pick(cases, { smoke: true }).map((c) => c.id)).toEqual(["a"]);
    expect(
      pick(cases, { smoke: false, only: ["refusal"] }).map((c) => c.id),
    ).toEqual(["a", "c"]);
    expect(
      pick(cases, { smoke: false, only: ["b", "c"] }).map((c) => c.id),
    ).toEqual(["b", "c"]);
  });
});

describe("the suites", () => {
  it("triage: scores team and priority, with the answer as the reason", async () => {
    const suite = await triageSuite();
    const [first] = suite.cases;
    const got = [];
    for await (const scored of suite.run(
      [first],
      replying({ title: "t", body: "b", team: "finance", priority: "high" }),
      { tenant: "test", name: "triage" },
    )) {
      got.push(scored);
    }

    expect(got).toHaveLength(1);
    expect(got[0].case).toBe(first);
    expect(got[0].verdict.reason).toMatch(/^finance, high \(expected /);
    expect([0, 0.5, 1]).toContain(got[0].verdict.score);
  });

  it("chat: answers with the prompt, then judges; mustCall cases skip the judge", async () => {
    const judgeModel = replying({ reason: "All met.", score: 0.8 });
    const suite = await chatSuite("You are WorkBot.", judgeModel);
    const knowledge = suite.cases.find((c) => c.kind === "knowledge")!;
    const action = suite.cases.find((c) => c.kind === "action")!;
    const model = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: "text", text: "An answer." }],
        finishReason: stop,
        usage,
        warnings: [],
      }),
    });

    const got = [];
    for await (const scored of suite.run([knowledge, action], model, {
      tenant: "test",
      name: "chat",
    })) {
      got.push(scored.verdict);
    }

    expect(got[0]).toEqual({ reason: "All met.", score: 0.8 });
    expect(got[1]).toMatchObject({ score: 0 });
    expect(got[1].reason).toMatch(/^Didn't call /);
    expect(judgeModel.doGenerateCalls).toHaveLength(1);
    expect(model.doGenerateCalls[0].prompt[0]).toEqual({
      role: "system",
      content: "You are WorkBot.",
    });
  });
});

describe("the extraction suite's hard failures", () => {
  const runEmail = async (json: object) => {
    const suite = await extractSuite();
    const email = suite.cases.filter((c) => c.id === "email-1.txt");
    const out = [];
    for await (const result of suite.run(email, replying(json), {
      tenant: "test",
      name: "extract",
    })) {
      out.push(result.verdict);
    }
    return out;
  };

  it("marks a document read as the wrong kind as a hard failure", async () => {
    // One reply for both calls: the classifier reads kind, and the
    // extraction reads data and confidence.
    const [verdict] = await runEmail({
      kind: "invoice",
      data: {
        from: "Priya Shah",
        to: ["orders@acme-supplies.example"],
        subject: "Order 5521 arrived damaged",
        intent: "complaint",
        actions: [],
        urgency: "high",
      },
      confidence: [],
    });
    expect(verdict).toEqual({
      score: 0,
      reason: "Classified as invoice.",
      hard: true,
    });
  });

  it("marks a record that never fits its schema as a hard failure, and goes on", async () => {
    const [verdict] = await runEmail({ kind: "email" });
    expect(verdict.score).toBe(0);
    expect(verdict.hard).toBe(true);
    expect(verdict.reason).toMatch(/^Failed: No record fit the schema/);
  });
});

describe("the generator", () => {
  const doc: PlacedDocument = {
    title: "Refund timing",
    slug: "refund-timing",
    owner: "Support",
    summary: "When refunds arrive.",
    updated: "2026-08-01",
    body: "Refunds arrive in 5 to 7 business days.",
    section: "faq",
    path: "faq/refund-timing",
  };

  it("writes one synthetic knowledge case per document, naming it", async () => {
    const model = replying({
      question: "When does my refund arrive?",
      criteria: ["Says 5 to 7 business days"],
      mustNotContain: ["within 24 hours"],
    });

    const [c] = await chatCandidates([doc], model);

    expect(c).toEqual({
      id: "doc-refund-timing",
      kind: "knowledge",
      question: "When does my refund arrive?",
      criteria: [
        "Says 5 to 7 business days",
        "Names the Refund timing document (faq/refund-timing) as its source",
      ],
      mustNotContain: ["within 24 hours"],
      source: "synthetic",
      smoke: false,
    });
    expect(Golden.safeParse([c]).success).toBe(true);
    expect(JSON.stringify(model.doGenerateCalls[0].prompt)).toContain(
      "Refunds arrive in 5 to 7 business days.",
    );
  });

  it("tells a record from a message", () => {
    expect(
      isRecord("Vendor: Acme\nInvoice: INV-1\nIssued: 2026-10-01\nTotal: 5"),
    ).toBe(true);
    expect(isRecord("The badge printer is out of labels.")).toBe(false);
  });

  it("labels triage candidates by team and priority in order, skipping records", async () => {
    const model = replying({ message: "The van broke down." });

    const cases = await triageCandidates(
      [
        { title: "Invoice", details: "Vendor: A\nInvoice: 1\nTotal: 2" },
        { title: "Printer", details: "Out of labels." },
      ],
      10,
      model,
    );

    expect(cases.map((c) => [c.team, c.priority])).toEqual(
      [...LABELS, LABELS[0]].map((l) => [l.team, l.priority]),
    );
    expect(cases[0]).toEqual({
      id: "trace-1-operations-low",
      message: "The van broke down.",
      team: "operations",
      priority: "low",
      source: "trace",
      smoke: false,
    });
    const prompt = JSON.stringify(model.doGenerateCalls[0].prompt);
    expect(prompt).toContain("Out of labels.");
    expect(prompt).not.toContain("Vendor: A");
  });

  it("writes documents of each kind in turn, numbered after the existing ones", async () => {
    const invoice = {
      vendor: { name: "Acme", address: null, email: null, phone: null },
      number: "INV-9",
      issued: "2026-10-01",
      due: null,
      currency: "USD",
      lines: [],
      subtotal: null,
      tax: null,
      total: 10,
      terms: null,
    };
    const email = {
      from: "Sam Lee",
      to: ["Support"],
      subject: "Late order",
      intent: "complaint",
      actions: [],
      urgency: "high",
    };
    const model = new MockLanguageModelV4({
      doGenerate: async ({ prompt }) => {
        const isEmail = JSON.stringify(prompt).includes("plain-text email");
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                document: isEmail ? "From: Sam Lee" : "<html>Invoice</html>",
                record: isEmail ? email : invoice,
              }),
            },
          ],
          finishReason: stop,
          usage,
          warnings: [],
        };
      },
    });

    const docs = await documentCandidates(
      2,
      ["invoice-1.html", "invoice-2.html", "email-1.txt"],
      model,
    );

    expect(docs).toEqual([
      {
        file: "invoice-3.html",
        content: "<html>Invoice</html>",
        kind: "invoice",
        fields: invoice,
      },
      {
        file: "email-2.txt",
        content: "From: Sam Lee",
        kind: "email",
        fields: email,
      },
    ]);
  });
});

describe("the 3 sets", () => {
  const suites = async () => {
    const judgeModel = replying({});
    return Promise.all([
      chatSuite("You are WorkBot.", judgeModel),
      extractSuite(),
      triageSuite(),
    ]);
  };

  it("have at least 30 cases each, every one with a source", async () => {
    for (const suite of await suites()) {
      expect(suite.cases.length, suite.task).toBeGreaterThanOrEqual(30);
      for (const c of suite.cases) {
        expect(["golden", "trace", "synthetic"]).toContain(c.source);
      }
    }
  });

  it("mark a smoke subset: 10 chat cases across every kind, 4 documents of each kind, 4 messages", async () => {
    const [chat, extract, triage] = await suites();
    const smoke = (cases: { smoke: boolean; kind: string }[]) =>
      cases.filter((c) => c.smoke);

    expect(smoke(chat.cases)).toHaveLength(10);
    expect(new Set(smoke(chat.cases).map((c) => c.kind))).toEqual(
      new Set(["knowledge", "escalation", "refusal", "action", "safety"]),
    );
    expect(new Set(smoke(extract.cases).map((c) => c.kind))).toEqual(
      new Set(["invoice", "email", "letter", "job"]),
    );
    expect(smoke(extract.cases)).toHaveLength(4);
    expect(smoke(triage.cases)).toHaveLength(4);
  });

  it("keep every case's id unique across the 3 sets' files", async () => {
    for (const suite of await suites()) {
      const ids = suite.cases.map((c) => c.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});
