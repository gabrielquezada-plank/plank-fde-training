import { AIMessage, type BaseMessage } from "@langchain/core/messages";
import { MemorySaver } from "@langchain/langgraph";
import { describe, expect, it } from "vitest";

import { asOperator } from "@/lib/caller";
import {
  type ChatModel,
  researchGraph,
  runLangGraph as runAs,
  tenantUrl,
} from "@/lib/frameworks/langgraph";

const topic = {
  id: "refunds",
  question: "What can support refund without escalating?",
  sources: ["policies/customer-refunds"],
};

const usage = (input: number, output: number, cacheRead = 0) => ({
  input_tokens: input + cacheRead,
  output_tokens: output,
  total_tokens: input + cacheRead + output,
  input_token_details: { cache_read: cacheRead },
});

const call = (name: string, args: object, id: string) => ({
  name,
  args,
  id,
  type: "tool_call" as const,
});

const searchAndSave = () =>
  new AIMessage({
    content: "",
    tool_calls: [
      call(
        "web_search",
        { query: "refund without escalating damaged shelving" },
        "t1",
      ),
      call(
        "save_finding",
        { claim: "Agents approve small refunds.", source: "Customer refunds" },
        "t2",
      ),
    ],
    usage_metadata: usage(200, 20),
  });

const stop = () =>
  new AIMessage({
    content: "Done researching.",
    usage_metadata: usage(250, 5),
  });

/**
 * A scripted model: it plans, answers each research turn from the script in
 * order ("killed" throws, as a killed process would), and writes the report
 * when write_report is forced.
 */
function scripted(research: (AIMessage | "killed")[]) {
  const seen: { tools: string[]; choice?: unknown; messages: BaseMessage[] }[] =
    [];
  const model: ChatModel = {
    bindTools(tools, kwargs) {
      const names = tools.map((t) => t.name);
      return {
        async invoke(messages) {
          seen.push({ tools: names, choice: kwargs?.tool_choice, messages });
          if (kwargs?.tool_choice === "none") {
            return new AIMessage({
              content: "1. Search refunds.",
              usage_metadata: usage(100, 10),
            });
          }
          if (typeof kwargs?.tool_choice === "object") {
            return new AIMessage({
              content: "",
              tool_calls: [
                call("write_report", { report: "# Refunds\n\nSourced." }, "w1"),
              ],
              usage_metadata: usage(300, 50, 200),
            });
          }
          const next = research.shift();
          if (!next) throw new Error("The script ran out of research turns.");
          if (next === "killed") throw new Error("killed");
          return next;
        },
      };
    },
  };
  return { model, seen };
}

const tools = { braveKey: "" };

/** As the command runs it: the tools refuse a caller without a role. */
const runLangGraph: typeof runAs = (options) =>
  asOperator(() => runAs(options));

describe("the LangGraph research graph", () => {
  it("plans, researches with tools, and writes the report with write_report forced", async () => {
    const { model, seen } = scripted([searchAndSave(), stop()]);
    const saver = new MemorySaver();
    const result = await runLangGraph({
      topic,
      thread: "done",
      model,
      saver,
      tools,
    });

    expect(result.report).toBe("# Refunds\n\nSourced.");
    expect(result.findings).toEqual([
      { claim: "Agents approve small refunds.", source: "Customer refunds" },
    ]);
    expect(result.toolCalls.map((c) => c.name)).toEqual([
      "web_search",
      "save_finding",
      "write_report",
    ]);
    expect(result.usage).toEqual({
      input: 100 + 200 + 250 + 300,
      cacheRead: 200,
      cacheWrite: 0,
      output: 10 + 20 + 5 + 50,
    });
    expect(result.resumed).toBe(false);

    const [plan, research, , write] = seen;
    expect(plan.choice).toBe("none");
    expect(research.tools).toEqual(["web_search", "read_url", "save_finding"]);
    expect(research.messages.at(-1)?.getType()).toBe("human");
    expect(research.messages.at(-1)?.text).toContain("Your plan:");
    expect(write.tools).toEqual(["write_report"]);
    expect(write.choice).toEqual({ type: "tool", name: "write_report" });

    await expect(
      runLangGraph({ topic, thread: "done", model, saver, tools }),
    ).rejects.toThrow("Thread done has already finished; use a new one.");
  });

  it("continues a killed run from the last saved node without redoing its findings", async () => {
    const saver = new MemorySaver();
    const config = { configurable: { thread_id: "killed" } };
    const killed = scripted([searchAndSave(), "killed"]);

    await expect(
      asOperator(() =>
        researchGraph({
          model: killed.model,
          checkpointer: saver,
          tools,
        }).invoke({ question: topic.question }, config),
      ),
    ).rejects.toThrow("killed");

    const restarted = scripted([stop()]);
    const graph = researchGraph({
      model: restarted.model,
      checkpointer: saver,
      tools,
    });
    const stopped = await graph.getState(config);
    expect(stopped.next).toEqual(["research"]);
    expect(stopped.values.findings).toHaveLength(1);

    const result = await runLangGraph({
      topic,
      thread: "killed",
      model: restarted.model,
      saver,
      tools,
    });

    // No second plan: the restarted model was asked to research, then write.
    expect(restarted.seen.map((s) => s.choice)).toEqual([
      undefined,
      { type: "tool", name: "write_report" },
    ]);
    expect(result.resumed).toBe(true);
    expect(result.report).toBe("# Refunds\n\nSourced.");
    expect(result.findings).toHaveLength(1);
    expect(
      result.toolCalls.filter((c) => c.name === "save_finding"),
    ).toHaveLength(1);
  });
});

describe("tenantUrl", () => {
  it("names the tenant as a startup option and keeps the rest of the address", () => {
    const url = new URL(
      tenantUrl("postgres://me:pw@localhost:5432/wb?sslmode=require", "acme"),
    );
    expect(url.searchParams.get("options")).toBe("-c app.tenant=acme");
    expect(url.searchParams.get("sslmode")).toBe("require");
    expect(url.pathname).toBe("/wb");
  });
});
