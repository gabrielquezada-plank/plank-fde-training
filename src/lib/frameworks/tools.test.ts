import { describe, expect, it } from "vitest";

import { actingAs } from "@/lib/fixtures/acting-as";
import { getDocument } from "@/lib/knowledge";
import {
  comparisonTable,
  readTopics,
  resultOf,
} from "@/lib/frameworks/researcher";
import { notebook, researchTools } from "@/lib/frameworks/tools";
import { runTool } from "@/lib/tools";

const noKey = () => {
  const into = notebook();
  return {
    into,
    tools: actingAs("agent", researchTools(into, { braveKey: "" })),
  };
};

describe("the research tools with no key", () => {
  it("searches the knowledge base, reads the address it gives, and saves a finding and a report", async () => {
    const { into, tools } = noKey();

    const search = await runTool(tools, "web_search", {
      query:
        "How much can support refund without escalating, and do I need a photo of the damaged shelving?",
    });
    expect(search.isError).toBe(false);
    const address = /knowledge:\/\/\S+/.exec(search.result)?.[0];
    expect(address).toBe("knowledge://policies/customer-refunds");

    const read = await runTool(tools, "read_url", { url: address });
    expect(read.isError).toBe(false);
    expect(read.result.split("\n")[0]).toBe("# Customer refunds");

    await runTool(tools, "save_finding", {
      claim: "Support can refund small amounts without escalating.",
      source: "Customer refunds",
    });
    await runTool(tools, "write_report", { report: "# Refunds\n\nDetails." });
    expect(into).toEqual({
      findings: [
        {
          claim: "Support can refund small amounts without escalating.",
          source: "Customer refunds",
        },
      ],
      report: "# Refunds\n\nDetails.",
    });
  });

  it("returns one result per document, at most 5", async () => {
    const { tools } = noKey();
    const { result } = await runTool(tools, "web_search", {
      query: "order delivery refund return",
    });
    const addresses = result.match(/knowledge:\/\/\S+/g) ?? [];
    expect(addresses.length).toBeGreaterThan(1);
    expect(addresses.length).toBeLessThanOrEqual(5);
    expect(new Set(addresses).size).toBe(addresses.length);
  });

  it("refuses a missing document and an address that isn't one", async () => {
    const { tools } = noKey();
    const missing = await runTool(tools, "read_url", {
      url: "knowledge://faq/no-such-thing",
    });
    expect(missing).toMatchObject({ isError: true });
    expect(missing.result).toContain("There is no document");
    const local = await runTool(tools, "read_url", { url: "/etc/passwd" });
    expect(local.isError).toBe(true);
  });
});

describe("the research tools with a key", () => {
  it("searches the web through Brave and reads a page", async () => {
    const into = notebook();
    const tools = actingAs(
      "viewer",
      researchTools(into, {
        braveKey: "test-key",
        fetch: async () =>
          Response.json({
            web: {
              results: [
                {
                  title: "Refunds explained",
                  url: "https://example.com/refunds",
                  description: "How <b>refunds</b> work.",
                },
              ],
            },
          }),
      }),
    );
    const { result } = await runTool(tools, "web_search", { query: "refunds" });
    expect(result).toBe(
      "1. Refunds explained\nhttps://example.com/refunds\nHow refunds work.",
    );
  });
});

describe("the topics", () => {
  it("has 5 topics with distinct ids, each answered by documents that exist", async () => {
    const topics = await readTopics();
    expect(topics).toHaveLength(5);
    expect(new Set(topics.map((t) => t.id)).size).toBe(5);
    expect(topics.map((t) => t.id)).toContain("refunds");
    for (const source of topics.flatMap((t) => t.sources)) {
      expect(await getDocument(source), source).toBeDefined();
    }
  });
});

describe("resultOf", () => {
  const usage = { input: 1_000_000, cacheRead: 0, cacheWrite: 0, output: 0 };

  it("prices the usage and takes the report and findings from the notebook", () => {
    const result = resultOf({
      framework: "langgraph",
      topic: "refunds",
      notebook: {
        findings: [{ claim: "A fact.", source: "Customer refunds" }],
        report: "The report.",
      },
      toolCalls: [{ name: "save_finding", input: {} }],
      usage,
      startedAt: Date.now() - 50,
    });
    expect(result).toMatchObject({
      report: "The report.",
      findings: [{ claim: "A fact.", source: "Customer refunds" }],
      dollars: 0.1,
    });
    expect(result.ms).toBeGreaterThanOrEqual(50);
  });

  it("throws when the run wrote no report", () => {
    expect(() =>
      resultOf({
        framework: "claude",
        topic: "refunds",
        notebook: notebook(),
        toolCalls: [],
        usage,
        startedAt: Date.now(),
      }),
    ).toThrow("The claude run wrote no report.");
  });
});

describe("comparisonTable", () => {
  const run = (
    framework: "langgraph" | "claude",
    topic: string,
    ms: number,
    dollars: number,
  ) => ({
    framework,
    topic,
    report: "r",
    findings: [{ claim: "c", source: "s" }],
    toolCalls: [{ name: "web_search", input: {} }],
    usage: { input: 100, cacheRead: 10, cacheWrite: 0, output: 20 },
    dollars,
    ms,
  });

  it("prints a row per run and a totals row per framework, with averages", () => {
    const table = comparisonTable([
      run("langgraph", "refunds", 20_000, 0.004),
      run("langgraph", "returns", 30_000, 0.006),
      run("claude", "refunds", 18_000, 0.005),
    ]).split("\n");
    expect(table).toHaveLength(2 + 3 + 2);
    expect(table[2]).toBe(
      "| langgraph | refunds | 20.0 s | 1 | 100 | 10 | 0 | 20 | $0.0040 | 1 |",
    );
    expect(table[5]).toBe(
      "| **langgraph total (average)** | 2 runs | 50.0 s (25.0 s) | 2 (1) | 200 (100) | 20 (10) | 0 (0) | 40 (20) | $0.0100 ($0.0050) | 2 (1) |",
    );
    expect(table[6]).toContain("| **claude total (average)** | 1 runs |");
  });
});
