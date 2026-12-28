import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";

import { withTrace } from "@/lib/caller";
import { actingAs } from "@/lib/fixtures/acting-as";
import type { Browser } from "@/lib/browser-agent";
import {
  browseSite,
  formatEntry,
  investigate as investigateAs,
  investigationTools,
  promptFor,
  type Entry,
  type Run,
} from "@/lib/investigate";
import { searchPolicies } from "@/lib/policies";
import { costOf } from "@/lib/providers";

/** An agent's investigation: the tools refuse a caller without a role. */
const investigate: typeof investigateAs = (...args) =>
  withTrace({ role: "agent" }, () => investigateAs(...args));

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
const REPORT = `No. A $250 refund needs the support lead: agents can approve up to $200 per order.\n\nSources: ${SOURCE}`;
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
/** One step of the browser agent, which answers in JSON. */
const action = (next: object) => ({ text: JSON.stringify({ next }) });
const perCall = costOf("claude-haiku-5-5", {
  inputTokens: 100,
  outputTokens: 20,
})!;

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

/** The log without times, for comparing order and content. */
const shape = (log: Entry[]) =>
  log.map((e) =>
    e.kind === "thought"
      ? "thought"
      : e.kind === "tool"
        ? `${e.name}${e.failed ? " failed" : ""}`
        : `done (${e.outcome})`,
  );

describe("investigate, one agent", () => {
  it("searches the knowledge base, saves what it finds and reports with the source", async () => {
    const model = scriptedModel([
      {
        text: "I'll search the documents for refund limits first.",
        calls: [{ name: "find", input: { query: "refund support agent" } }],
      },
      {
        calls: [
          {
            name: "save_finding",
            input: {
              text: "Agents refund up to $200 per order; more needs the support lead.",
              source: SOURCE,
            },
          },
        ],
      },
      { calls: [{ name: "write_report", input: { report: REPORT } }] },
    ]);

    const result = await investigate(QUESTION, model, { braveKey: "" });

    expect(result).toMatchObject({
      complete: true,
      stopped: "answered",
      report: REPORT,
      findings: [{ source: SOURCE }],
      steps: 3,
      usage: { inputTokens: 300, outputTokens: 60 },
    });
    expect(result.total).toBeCloseTo(3 * perCall, 10);
    expect(shape(result.log)).toEqual([
      "thought",
      "find",
      "save_finding",
      "write_report",
      "done (answered)",
    ]);
    const find = result.log.find((e) => e.kind === "tool" && e.name === "find");
    expect(find).toMatchObject({ result: expect.stringContaining("faq/") });
  });

  it("reads the page's text when the browser gives up, and the report cites it", async () => {
    // One model for the agent and its browser agent, in the order they call it.
    const model = scriptedModel([
      {
        text: "The question names a portal, so I'll open it in the browser.",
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
            name: "write_report",
            input: {
              report: `INV-4411 was paid by ACH.\n\nSources: ${PORTAL}`,
            },
          },
        ],
      },
    ]);
    const { browser, calls } = fakeBrowser();
    let launches = 0;

    const result = await investigate("Is INV-4411 paid?", model, {
      braveKey: "",
      browser: async () => {
        launches++;
        return browser;
      },
      page,
    });

    expect(launches).toBe(1);
    expect(calls).toEqual([`goto ${PORTAL}`, "close"]);
    const call = result.log.find(
      (e) => e.kind === "tool" && e.name === "browse_site",
    );
    expect(call).toMatchObject({
      failed: false,
      result: expect.stringContaining("INV-4411: paid by ACH."),
    });
    expect(result.report).toContain(PORTAL);
    // The browser agent's call is on the run's bill too.
    expect(result.usage).toEqual({ inputTokens: 300, outputTokens: 60 });
    expect(result.total).toBeCloseTo(3 * perCall, 10);
  });

  it("tries a browser that failed again, and finishes on the second", async () => {
    const model = scriptedModel([
      {
        calls: [
          {
            name: "browse_site",
            input: { url: PORTAL, task: "Is INV-4411 paid?" },
          },
        ],
      },
      action({ action: "done", result: "Paid on 2026-09-10.", why: "shown" }),
      { calls: [{ name: "write_report", input: { report: "Paid." } }] },
    ]);
    const { browser } = fakeBrowser();
    let launches = 0;

    const result = await investigate("Is INV-4411 paid?", model, {
      braveKey: "",
      browser: async () => {
        if (++launches === 1) throw new Error("Chrome did not start");
        return browser;
      },
      page,
    });

    expect(launches).toBe(2);
    expect(
      result.log.find((e) => e.kind === "tool" && e.name === "browse_site"),
    ).toMatchObject({ result: "The browser finished: Paid on 2026-09-10." });
    expect(result.complete).toBe(true);
  });

  it("refuses a private address, and the agent goes on", async () => {
    const model = scriptedModel([
      {
        calls: [{ name: "read_url", input: { url: "http://10.0.0.7/admin" } }],
      },
      {
        calls: [
          {
            name: "write_report",
            input: {
              report: "That address isn't public, so I didn't read it.",
            },
          },
        ],
      },
    ]);

    const result = await investigate("What's on 10.0.0.7?", model, {
      braveKey: "",
    });

    expect(shape(result.log)).toEqual([
      "read_url failed",
      "write_report",
      "done (answered)",
    ]);
    expect(result.complete).toBe(true);
  });

  it("stops on its step limit with its findings, log and bill, and no report", async () => {
    const model = scriptedModel([
      {
        calls: [
          {
            name: "save_finding",
            input: { text: "Agents refund up to $200.", source: SOURCE },
          },
        ],
      },
      { calls: [{ name: "find", input: { query: "refund lead" } }] },
    ]);
    const times = [0, 1_000, 2_000, 3_000, 4_000, 5_000];

    const result = await investigate(QUESTION, model, {
      braveKey: "",
      limits: { steps: 2 },
      now: () => times.shift() ?? 9_000,
    });

    expect(result).toMatchObject({
      complete: false,
      stopped: "steps",
      steps: 2,
      findings: [{ source: SOURCE }],
    });
    expect(result.report).toMatch(
      /^The investigation stopped \(steps\) before a report was written\.\n\nFindings so far:\n1\. Agents refund up to \$200\. \(source: policies/,
    );
    expect(result.total).toBeCloseTo(2 * perCall, 10);
    expect(result.log.map((e) => e.at)).toEqual([0, 1_000, 2_000]);
  });
});

/** A run for testing a tool on its own. */
function testRun(model = scriptedModel([{ text: "unused" }])) {
  const spent: Array<number | undefined> = [];
  const run: Run = {
    model,
    findings: [],
    spend: (_usage, dollars) => void spent.push(dollars),
  };
  return { run, spent };
}

describe("the tools", () => {
  it("holds the knowledge tools, read_url, save_finding and write_report, and browse_site and web_search only when given", () => {
    const { run } = testRun();
    const names = (options: Parameters<typeof investigationTools>[1]) =>
      investigationTools(run, options).map((t) => t.name);
    expect(names({})).toEqual([
      "find",
      "ls",
      "cat",
      "grep",
      "read_url",
      "save_finding",
      "write_report",
    ]);
    expect(
      names({ braveKey: "k", browser: async () => fakeBrowser().browser }),
    ).toEqual([
      "find",
      "ls",
      "cat",
      "grep",
      "read_url",
      "browse_site",
      "web_search",
      "save_finding",
      "write_report",
    ]);
  });

  it("tells the agent to search for another page only when it can search", () => {
    expect(promptFor(true)).toContain("find another page");
    expect(promptFor(false)).not.toContain("web_search");
  });

  it("says so when the browser and the text fallback both fail, instead of throwing", async () => {
    const { run } = testRun();
    const [tool] = actingAs("agent", [
      browseSite(
        run,
        async () => {
          throw new Error("Chrome did not start");
        },
        { lookup: async () => ["10.0.0.7"] },
      ),
    ]);

    const result = await tool.run({ url: PORTAL, task: "Find INV-4411" });

    expect(result).toMatch(
      /^The browser could not finish \(failed: Chrome did not start\)\. Reading the page as text failed too: /,
    );
  });
});

describe("formatEntry", () => {
  const at = new Date(2026, 11, 14, 9, 5, 7).getTime();

  it("prints a thought with ·, a tool call with ⚙ and the finish with ✓, each with the clock", () => {
    expect(
      formatEntry({ at, kind: "thought", text: "I'll search\nthe documents." }),
    ).toBe("09:05:07 · I'll search the documents.");
    expect(
      formatEntry({
        at,
        kind: "tool",
        name: "read_url",
        input: { url: "http://10.0.0.1/" },
        result: "Refusing 10.0.0.1",
        failed: true,
      }),
    ).toBe(
      '09:05:07 ⚙ read_url {"url":"http://10.0.0.1/"} → error: Refusing 10.0.0.1',
    );
    expect(
      formatEntry({
        at,
        kind: "done",
        outcome: "answered",
        steps: 3,
        dollars: 0.0012,
      }),
    ).toBe("09:05:07 ✓ answered, 3 steps, $0.0012");
  });
});
