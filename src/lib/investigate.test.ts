import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";

import type { Browser } from "@/lib/browser-agent";
import {
  analystTools,
  browseSite,
  investigate,
  formatCost,
  formatEntry,
  webPrompt,
  webSpecialistTools,
  type Entry,
  type Run,
} from "@/lib/investigate";
import { searchPolicies } from "@/lib/policies";
import { costOf } from "@/lib/providers";

type Call = { name: string; input: unknown };

/** A model that answers from a script: each step is text, tool calls, or both. */
function scriptedModel(
  script: { text?: string; calls?: Call[] }[],
  delayMs = 0,
) {
  let step = 0;
  return new MockLanguageModelV4({
    modelId: "claude-haiku-5-5",
    doGenerate: async () => {
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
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

const SOURCE = "policies/customer-refunds#what-agents-can-approve";
const FINDING = {
  text: "Support agents can refund up to $200 per order; more goes to the support lead.",
  source: SOURCE,
};
const REPORT = `No. A $250 refund needs the support lead: agents can approve up to $200 per order.\n\nSources: ${SOURCE}`;

/** An analyst that delegates once, then writes the report. */
const delegatingAnalyst = () =>
  scriptedModel([
    {
      text: "I'll ask the knowledge base about refund limits first.",
      calls: [
        {
          name: "ask_knowledge_base",
          input: { question: "What refund can a support agent approve?" },
        },
      ],
    },
    { calls: [{ name: "write_report", input: { report: REPORT } }] },
  ]);

/** The log without times, for comparing order and content. */
const shape = (log: Entry[]) =>
  log.map((e) =>
    e.kind === "thought"
      ? `${e.agent} thought`
      : e.kind === "tool"
        ? `${e.agent} ${e.name}${e.failed ? " failed" : ""}`
        : `${e.agent} done (${e.outcome})`,
  );

describe("investigate", () => {
  it("delegates to the knowledge specialist, whose finding the report cites", async () => {
    const analyst = delegatingAnalyst();
    const knowledge = scriptedModel([
      { calls: [{ name: "find", input: { query: "refund approve" } }] },
      { calls: [{ name: "save_finding", input: FINDING }] },
      { text: `Agents can approve up to $200 per order (${SOURCE}).` },
    ]);
    const seen: Entry[] = [];

    const result = await investigate(
      QUESTION,
      { analyst, specialist: knowledge },
      { braveKey: "", on: { log: (e) => seen.push(e) } },
    );

    expect(result).toMatchObject({
      complete: true,
      stopped: "answered",
      report: REPORT,
      findings: [FINDING],
    });
    expect(result.report).toContain(result.findings[0].source);
    expect(shape(result.log)).toEqual([
      "analyst thought",
      "knowledge find",
      "knowledge save_finding",
      "knowledge thought",
      "knowledge done (answered)",
      "analyst ask_knowledge_base",
      "analyst write_report",
      "analyst done (answered)",
    ]);
    // on.log saw every entry as it happened.
    expect(seen).toEqual(result.log);

    // The specialist got the question and the findings so far, and the
    // analyst got the specialist's answer as the tool's result.
    expect(JSON.stringify(knowledge.doGenerateCalls[0].prompt)).toContain(
      "Known so far:\\nNo findings were saved.",
    );
    expect(JSON.stringify(analyst.doGenerateCalls[1].prompt)).toContain(
      "Agents can approve up to $200 per order",
    );

    // 2 analyst calls and 3 specialist calls, each 100 in and 20 out on Haiku.
    expect(result.steps).toBe(5);
    expect(result.usage).toEqual({ inputTokens: 500, outputTokens: 100 });
    expect(result.cost.analyst).toBeCloseTo((2 / 3) * result.cost.knowledge);
    expect(result.cost.web).toBe(0);
    expect(result.total).toBeCloseTo(
      result.cost.analyst + result.cost.knowledge,
    );
    const done = result.log.filter((e) => e.kind === "done");
    expect(done.map((e) => e.kind === "done" && e.steps)).toEqual([3, 2]);
  });

  it("hands each specialist the findings saved so far", async () => {
    const analyst = scriptedModel([
      { calls: [{ name: "save_finding", input: FINDING }] },
      {
        calls: [{ name: "ask_web", input: { question: "Anything newer?" } }],
      },
      { calls: [{ name: "write_report", input: { report: REPORT } }] },
    ]);
    const web = scriptedModel([{ text: "Nothing newer on the web." }]);

    const result = await investigate(
      QUESTION,
      { analyst, specialist: web },
      { braveKey: "" },
    );

    expect(JSON.stringify(web.doGenerateCalls[0].prompt)).toContain(
      `Known so far:\\n1. ${FINDING.text} (source: ${SOURCE})`,
    );
    expect(shape(result.log)).toContain("web done (answered)");
    expect(result.cost.web).toBeGreaterThan(0);
  });

  it("returns a sentence when a specialist stops on its step limit, keeping its findings", async () => {
    const analyst = delegatingAnalyst();
    const knowledge = scriptedModel([
      { calls: [{ name: "save_finding", input: FINDING }] },
      { calls: [{ name: "find", input: { query: "refund" } }] },
    ]);

    const result = await investigate(
      QUESTION,
      { analyst, specialist: knowledge },
      { braveKey: "" },
    );

    expect(knowledge.doGenerateCalls).toHaveLength(8);
    expect(result.findings).toEqual([FINDING]);
    const call = result.log.find(
      (e) => e.kind === "tool" && e.name === "ask_knowledge_base",
    );
    expect(call).toMatchObject({
      failed: false,
      result:
        "The knowledge specialist stopped (steps) before answering. The findings it saved are in the list.",
    });
    expect(result.complete).toBe(true);
  });

  it("fails a specialist that runs into the analyst's deadline as a tool, and the analyst goes on", async () => {
    const analyst = delegatingAnalyst();
    // Each specialist call takes longer than the analyst's whole run.
    const slow = scriptedModel([{ text: "Too late." }], 5_000);

    const result = await investigate(
      QUESTION,
      { analyst, specialist: slow },
      { braveKey: "", limits: { seconds: 3 } },
    );

    const call = result.log.find(
      (e) => e.kind === "tool" && e.name === "ask_knowledge_base",
    );
    expect(call).toMatchObject({
      failed: true,
      result: "The knowledge specialist ran out of the analyst's time.",
    });
    // The analyst still had its reserved time to write the report.
    expect(result).toMatchObject({ complete: true, report: REPORT });
    expect(shape(result.log)).toContain("knowledge done (time)");
  }, 10_000);

  it("returns the findings and log when a limit cuts the analyst off before the report", async () => {
    const analyst = scriptedModel([
      { calls: [{ name: "save_finding", input: FINDING }] },
      { calls: [{ name: "save_finding", input: FINDING }] },
    ]);

    const result = await investigate(
      QUESTION,
      { analyst, specialist: scriptedModel([{ text: "unused" }]) },
      { braveKey: "", limits: { steps: 2 } },
    );

    expect(result).toMatchObject({ complete: false, stopped: "steps" });
    expect(result.report).toBe(
      "The investigation stopped (steps) before a report was written.\n\n" +
        "Findings so far:\n" +
        `1. ${FINDING.text} (source: ${SOURCE})\n` +
        `2. ${FINDING.text} (source: ${SOURCE})`,
    );
    expect(shape(result.log).at(-1)).toBe("analyst done (steps)");
  });

  it("end to end: a limit cuts the analyst off after a specialist's work, keeping its findings, log and bill", async () => {
    const analyst = scriptedModel([
      {
        text: "I'll ask the knowledge base first.",
        calls: [
          {
            name: "ask_knowledge_base",
            input: { question: "What refund can an agent approve?" },
          },
        ],
      },
      { calls: [{ name: "ask_web", input: { question: "Anything else?" } }] },
    ]);
    const knowledge = scriptedModel([
      { calls: [{ name: "save_finding", input: FINDING }] },
      { text: `Up to $200 per order (${SOURCE}).` },
    ]);

    const result = await investigate(
      QUESTION,
      { analyst, specialist: knowledge },
      { braveKey: "", limits: { steps: 1 } },
    );

    expect(result).toMatchObject({
      complete: false,
      stopped: "steps",
      findings: [FINDING],
    });
    expect(result.report).toContain(`1. ${FINDING.text} (source: ${SOURCE})`);
    expect(shape(result.log)).toEqual([
      "analyst thought",
      "knowledge save_finding",
      "knowledge thought",
      "knowledge done (answered)",
      "analyst ask_knowledge_base",
      "analyst done (steps)",
    ]);
    expect(result.cost.analyst).toBeGreaterThan(0);
    expect(result.cost.knowledge).toBeGreaterThan(0);
    expect(result.total).toBeCloseTo(
      result.cost.analyst + result.cost.knowledge,
    );
  });

  it("stamps each entry with the injected clock", async () => {
    let t = Date.UTC(2026, 11, 14, 9, 30, 0);
    const result = await investigate(
      QUESTION,
      {
        analyst: scriptedModel([{ text: "No: the limit is $200 per order." }]),
        specialist: scriptedModel([{ text: "unused" }]),
      },
      { braveKey: "", now: () => (t += 1000) },
    );
    const times = result.log.map((e) => e.at);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(times[0]).toBeGreaterThan(Date.UTC(2026, 11, 14, 9, 30, 0));
  });

  it("treats the analyst's text answer without write_report as the report", async () => {
    const result = await investigate(
      QUESTION,
      {
        analyst: scriptedModel([{ text: "No: the limit is $200 per order." }]),
        specialist: scriptedModel([{ text: "unused" }]),
      },
      { braveKey: "" },
    );
    expect(result).toMatchObject({
      complete: true,
      report: "No: the limit is $200 per order.",
    });
    expect(shape(result.log)).toEqual([
      "analyst thought",
      "analyst done (answered)",
    ]);
  });

  it("keeps each run's findings apart", async () => {
    const save = (text: string) => ({
      analyst: scriptedModel([
        { calls: [{ name: "save_finding", input: { text, source: "x" } }] },
        { text: "Done." },
      ]),
      specialist: scriptedModel([{ text: "unused" }]),
    });
    const [a, b] = await Promise.all([
      investigate("A?", save("first"), { braveKey: "" }),
      investigate("B?", save("second"), { braveKey: "" }),
    ]);
    expect(a.findings.map((f) => f.text)).toEqual(["first"]);
    expect(b.findings.map((f) => f.text)).toEqual(["second"]);
  });
});

/** A run for testing one tool on its own. */
function testRun(model = scriptedModel([{ text: "unused" }])) {
  const spent: Array<[string, number | undefined]> = [];
  const run: Run = {
    model,
    findings: [],
    deadline: Date.now() + 60_000,
    reserve: 0,
    now: Date.now,
    record: () => {},
    spend: (agent, _usage, dollars) => void spent.push([agent, dollars]),
  };
  return { run, spent };
}

describe("the tools", () => {
  it("gives the analyst the 2 specialists, save_finding and write_report", () => {
    expect(analystTools(testRun().run, {}).map((t) => t.name)).toEqual([
      "ask_knowledge_base",
      "ask_web",
      "save_finding",
      "write_report",
    ]);
  });

  it("gives the web specialist read_url, and browse_site and web_search only when given", () => {
    const { run } = testRun();
    const names = (options: Parameters<typeof webSpecialistTools>[1]) =>
      webSpecialistTools(run, options).map((t) => t.name);
    expect(names({})).toEqual(["read_url"]);
    expect(
      names({ braveKey: "key", browser: async () => ({}) as Browser }),
    ).toEqual(["read_url", "browse_site", "web_search"]);
  });

  it("browse_site works the page in a browser, closes it and bills the web specialist", async () => {
    const calls: string[] = [];
    const browser: Browser = {
      goto: async (url) => void calls.push(`goto ${url}`),
      screenshot: async () => Buffer.from([0x89, 0x50, 0x4e, 0x47]),
      click: async () => {},
      type: async () => {},
      press: async () => {},
      scroll: async () => {},
      wait: async () => {},
      url: () => "https://portal.example/",
      close: async () => void calls.push("close"),
    };
    const answer = {
      next: { action: "done", result: "Paid on 2026-09-10.", why: "shown" },
    };
    const model = new MockLanguageModelV4({
      modelId: "claude-haiku-5-5",
      doGenerate: async () => ({
        content: [{ type: "text", text: JSON.stringify(answer) }],
        finishReason: { unified: "stop", raw: undefined },
        usage: {
          inputTokens: {
            total: 1000,
            noCache: 1000,
            cacheRead: undefined,
            cacheWrite: undefined,
          },
          outputTokens: { total: 50, text: 50, reasoning: undefined },
        },
        warnings: [],
      }),
    });
    const { run, spent } = testRun(model);
    const opened: string[] = [];
    const tool = browseSite(run, async (start) => {
      opened.push(start);
      return browser;
    });

    const result = await tool.run({
      url: "https://portal.example/",
      task: "Find INV-4411's status",
    });

    expect(result).toBe("The browser finished: Paid on 2026-09-10.");
    expect(opened).toEqual(["https://portal.example/"]);
    expect(calls).toEqual(["goto https://portal.example/", "close"]);
    expect(spent).toHaveLength(1);
    expect(spent[0][0]).toBe("web");
    expect(spent[0][1]).toBeGreaterThan(0);
  });
});

describe("browse_site's fallback", () => {
  const PORTAL = "https://portal.example/invoices";
  const PAGE =
    "<html><head><title>Invoices</title></head><body><p>INV-4411: paid by ACH.</p></body></html>";
  /** readPage's network, faked: a public address and one page. */
  const page = {
    lookup: async () => ["93.184.215.14"],
    fetch: (async () =>
      new Response(PAGE, {
        headers: { "content-type": "text/html" },
      })) as unknown as typeof globalThis.fetch,
  };
  const action = (next: object) => ({ text: JSON.stringify({ next }) });

  /** A browser that records what it was told to do; screenshot can throw. */
  function fakeBrowser(throwOnShot?: number) {
    const calls: string[] = [];
    let shots = 0;
    const browser: Browser = {
      goto: async (url) => void calls.push(`goto ${url}`),
      screenshot: async () => {
        if (++shots === throwOnShot) throw new Error("Target crashed");
        return Buffer.from([0x89, 0x50, 0x4e, 0x47]);
      },
      click: async (x, y) => void calls.push(`click ${x},${y}`),
      type: async (text) => void calls.push(`type ${text}`),
      press: async (key) => void calls.push(`press ${key}`),
      scroll: async () => void calls.push("scroll"),
      wait: async () => void calls.push("wait"),
      url: () => PORTAL,
      close: async () => void calls.push("close"),
    };
    return { browser, calls };
  }

  it("returns the page's text when the agent gives up, without a retry", async () => {
    const { browser, calls } = fakeBrowser();
    const model = scriptedModel([
      action({
        action: "give_up",
        reason: "The page asks for a login",
        why: "no way in",
      }),
    ]);
    const { run, spent } = testRun(model);
    let launches = 0;
    const tool = browseSite(
      run,
      async () => {
        launches++;
        return browser;
      },
      page,
    );

    const result = await tool.run({ url: PORTAL, task: "Find INV-4411" });

    expect(result).toMatch(
      /^The browser could not finish \(gave_up: The page asks for a login\)\. The page's text instead:/,
    );
    expect(result).toContain("INV-4411: paid by ACH.");
    expect(calls).toEqual([`goto ${PORTAL}`, "close"]);
    expect(launches).toBe(1);
    expect(spent).toHaveLength(1);
  });

  it("end to end: the web specialist reads the page's text when the browser gives up, and the report cites it", async () => {
    const analyst = scriptedModel([
      {
        text: "The question names a portal, so I'll ask the web specialist.",
        calls: [{ name: "ask_web", input: { question: "Is INV-4411 paid?" } }],
      },
      {
        calls: [
          {
            name: "write_report",
            input: {
              report: `INV-4411 was paid by ACH.\n\nSources: ${PORTAL}`,
            },
          },
        ],
      },
    ]);
    const small = scriptedModel([
      {
        calls: [
          {
            name: "browse_site",
            input: { url: PORTAL, task: "Is INV-4411 paid?" },
          },
        ],
      },
      action({ action: "give_up", reason: "A login wall", why: "no way in" }),
      {
        calls: [
          {
            name: "save_finding",
            input: { text: "INV-4411 was paid by ACH.", source: PORTAL },
          },
        ],
      },
      { text: `INV-4411 was paid by ACH (${PORTAL}).` },
    ]);
    const { browser } = fakeBrowser();

    const result = await investigate(
      "Is INV-4411 paid?",
      { analyst, specialist: small },
      { braveKey: "", browser: async () => browser, page },
    );

    const call = result.log.find(
      (e) => e.kind === "tool" && e.name === "browse_site",
    );
    expect(call).toMatchObject({ failed: false });
    expect(call?.kind === "tool" && call.result).toMatch(
      /^The browser could not finish \(gave_up: A login wall\)\. The page's text instead:[\s\S]*INV-4411: paid by ACH\./,
    );
    expect(result.findings).toEqual([
      { text: "INV-4411 was paid by ACH.", source: PORTAL },
    ]);
    expect(result.report).toContain(PORTAL);
    expect(shape(result.log)).toEqual([
      "analyst thought",
      "web browse_site",
      "web save_finding",
      "web thought",
      "web done (answered)",
      "analyst ask_web",
      "analyst write_report",
      "analyst done (answered)",
    ]);
    // 3 specialist calls and the browser agent's 1 are the web's bill.
    expect(result.tokens.web).toEqual({ inputTokens: 400, outputTokens: 80 });
    expect(result.cost.knowledge).toBe(0);
  });

  it("stops at a failed screenshot without a relaunch, and falls back to the text, on the web specialist's bill", async () => {
    const analyst = scriptedModel([
      {
        calls: [{ name: "ask_web", input: { question: "Is INV-4411 paid?" } }],
      },
      {
        calls: [{ name: "write_report", input: { report: "Not confirmed." } }],
      },
    ]);
    // One small model for the web specialist and its browser agent, in the
    // order they call it. The browser agent makes one call: its screenshot
    // dies before the second, so no model call follows the click.
    const small = scriptedModel([
      {
        calls: [
          {
            name: "browse_site",
            input: { url: PORTAL, task: "Is INV-4411 paid?" },
          },
        ],
      },
      action({ action: "click", x: 400, y: 106, why: "focus the field" }),
      { text: "The browser stopped early; the page's text is all I have." },
    ]);
    const crashed = fakeBrowser(2); // dies on its second screenshot
    let launches = 0;

    const result = await investigate(
      "Is INV-4411 paid?",
      { analyst, specialist: small },
      {
        braveKey: "",
        browser: async () => {
          launches++;
          return crashed.browser;
        },
        page,
      },
    );

    expect(launches).toBe(1);
    expect(crashed.calls).toEqual([`goto ${PORTAL}`, "click 400,106", "close"]);
    const call = result.log.find(
      (e) => e.kind === "tool" && e.name === "browse_site",
    );
    expect(call).toMatchObject({
      failed: false,
      result: expect.stringContaining(
        "could not finish (stopped: Screenshot failed: Target crashed)",
      ),
    });
    // 3 model calls: the specialist's 2 and the browser agent's 1.
    const perCall = costOf("claude-haiku-5-5", {
      inputTokens: 100,
      outputTokens: 20,
    })!;
    expect(result.cost.web).toBeCloseTo(3 * perCall, 10);
    expect(result.tokens.web).toEqual({ inputTokens: 300, outputTokens: 60 });
  });

  it("falls back to the text after the retry throws too, and says why", async () => {
    const { run } = testRun();
    let launches = 0;
    const tool = browseSite(
      run,
      async () => {
        launches++;
        throw new Error("Chrome did not start");
      },
      page,
    );

    const result = await tool.run({ url: PORTAL, task: "Find INV-4411" });

    expect(launches).toBe(2);
    expect(result).toMatch(
      /^The browser could not finish \(failed: Chrome did not start\)\. The page's text instead:/,
    );
  });

  it("says so when the text fallback fails too, instead of throwing", async () => {
    const { run } = testRun(
      scriptedModel([action({ action: "give_up", reason: "stuck", why: "x" })]),
    );
    const tool = browseSite(run, async () => fakeBrowser().browser, {
      lookup: async () => ["10.0.0.7"],
    });

    const result = await tool.run({ url: PORTAL, task: "Find INV-4411" });

    expect(result).toMatch(
      /^The browser could not finish \(gave_up: stuck\)\. Reading the page as text failed too: /,
    );
  });

  it("tells the web specialist to search for another page only when it can search", () => {
    expect(webPrompt(true)).toContain("find another page");
    expect(webPrompt(false)).not.toContain("web_search");
  });
});

describe("costOf", () => {
  it("prices tokens at the model's published rates", () => {
    // Haiku: $0.10 per million in, $0.50 per million out.
    expect(
      costOf("claude-haiku-5-5", {
        inputTokens: 1_000_000,
        outputTokens: 1_000_000,
      }),
    ).toBeCloseTo(0.6);
    expect(costOf("no-such-model", { inputTokens: 1, outputTokens: 1 })).toBe(
      undefined,
    );
  });
});

describe("formatEntry", () => {
  const at = new Date(2026, 11, 14, 9, 5, 7).getTime();

  it("prints a thought with ·, a tool call with ⚙ and a finish with ✓, each with the clock and agent", () => {
    expect(
      formatEntry({
        at,
        agent: "analyst",
        kind: "thought",
        text: "I'll ask\nthe knowledge base.",
      }),
    ).toBe("09:05:07 analyst   · I'll ask the knowledge base.");
    expect(
      formatEntry({
        at,
        agent: "knowledge",
        kind: "tool",
        name: "find",
        input: { query: "refund" },
        result: "…",
        failed: false,
      }),
    ).toBe('09:05:07 knowledge ⚙ find {"query":"refund"}');
    expect(
      formatEntry({
        at,
        agent: "web",
        kind: "tool",
        name: "read_url",
        input: { url: "http://10.0.0.1/" },
        result: "Refusing 10.0.0.1",
        failed: true,
      }),
    ).toBe(
      '09:05:07 web       ⚙ read_url {"url":"http://10.0.0.1/"} → error: Refusing 10.0.0.1',
    );
    expect(
      formatEntry({
        at,
        agent: "web",
        kind: "done",
        outcome: "answered",
        steps: 3,
        dollars: 0.0012,
      }),
    ).toBe("09:05:07 web       ✓ answered, 3 steps, $0.0012");
  });

  it("prints the cost by agent and in all", () => {
    expect(
      formatCost({
        cost: { analyst: 0.002, knowledge: 0.001, web: 0.0005 },
        total: 0.0035,
      }),
    ).toBe(
      "Cost: analyst $0.0020 · knowledge $0.0010 · web $0.0005 · total $0.0035",
    );
  });
});
