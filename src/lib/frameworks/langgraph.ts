import { randomUUID } from "node:crypto";

import { ChatAnthropic } from "@langchain/anthropic";
import {
  type AIMessage,
  type AIMessageChunk,
  type BaseMessage,
  HumanMessage,
  SystemMessage,
  ToolMessage,
} from "@langchain/core/messages";
import {
  Annotation,
  type BaseCheckpointSaver,
  END,
  MemorySaver,
  START,
  StateGraph,
} from "@langchain/langgraph";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { z } from "zod";

import { ANTHROPIC_API_KEY, CUSTOMER, DATABASE_URL } from "@/lib/env";
import {
  INSTRUCTIONS,
  MAX_STEPS,
  MODEL,
  resultOf,
  type ResearchResult,
  type Topic,
} from "@/lib/frameworks/researcher";
import {
  type Finding,
  notebook,
  researchTools,
  type ResearchToolOptions,
} from "@/lib/frameworks/tools";
import { type CallUsage } from "@/lib/providers";
import { type Tool } from "@/lib/tool";
import { runTool } from "@/lib/tools";

/**
 * The research agent as a LangGraph.js graph: plan once, research with the
 * tools until the model stops, then write the report with write_report
 * forced. The checkpointer saves the state after every node, so a run killed
 * midway continues from the last saved node with its findings.
 */

type ToolCallRecord = ResearchResult["toolCalls"][number];

const NO_USAGE: CallUsage = {
  input: 0,
  cacheRead: 0,
  cacheWrite: 0,
  output: 0,
};

const append = <T>(a: T[], b: T[]) => a.concat(b);

export const State = Annotation.Root({
  question: Annotation<string>,
  messages: Annotation<BaseMessage[]>({ reducer: append, default: () => [] }),
  findings: Annotation<Finding[]>({ reducer: append, default: () => [] }),
  toolCalls: Annotation<ToolCallRecord[]>({
    reducer: append,
    default: () => [],
  }),
  usage: Annotation<CallUsage>({
    reducer: (a, b) => ({
      input: a.input + b.input,
      cacheRead: a.cacheRead + b.cacheRead,
      cacheWrite: a.cacheWrite + b.cacheWrite,
      output: a.output + b.output,
    }),
    default: () => NO_USAGE,
  }),
  report: Annotation<string | undefined>,
});
type State = typeof State.State;

type Reply = AIMessage | AIMessageChunk;

/** What the graph needs of a chat model: ChatAnthropic, or a scripted fake. */
export type ChatModel = {
  bindTools(
    tools: ReturnType<typeof anthropicTool>[],
    kwargs?: {
      tool_choice?: "none" | { type: "tool"; name: string };
    },
  ): { invoke(messages: BaseMessage[]): Promise<Reply> };
};

const anthropicTool = (t: Tool) => ({
  name: t.name,
  description: t.description,
  input_schema: z.toJSONSchema(t.input) as {
    type: "object";
    [key: string]: unknown;
  },
});

/** A reply's tokens, with LangChain's input total split back by the cache. */
function usageOf(reply: Reply): CallUsage {
  const u = reply.usage_metadata;
  if (!u) return NO_USAGE;
  const cacheRead = u.input_token_details?.cache_read ?? 0;
  const cacheWrite = u.input_token_details?.cache_creation ?? 0;
  return {
    input: u.input_tokens - cacheRead - cacheWrite,
    cacheRead,
    cacheWrite,
    output: u.output_tokens,
  };
}

const lastReply = (state: State) => state.messages.at(-1) as Reply | undefined;

const system = new SystemMessage(INSTRUCTIONS);

export function researchGraph({
  model,
  checkpointer,
  tools: toolOptions,
}: {
  model: ChatModel;
  checkpointer: BaseCheckpointSaver;
  tools?: ResearchToolOptions;
}) {
  // Each node builds its tools on a notebook of its own and returns what
  // they saved as state, so the checkpoint, not a live object, holds it.
  const toolsOn = (into = notebook()) => {
    const all = researchTools(into, toolOptions);
    return {
      into,
      research: all.filter((t) => t.name !== "write_report"),
      write: all.filter((t) => t.name === "write_report"),
    };
  };
  const { research, write } = toolsOn();
  const researcher = model.bindTools(research.map(anthropicTool));
  const planner = model.bindTools(research.map(anthropicTool), {
    tool_choice: "none",
  });
  const writer = model.bindTools(write.map(anthropicTool), {
    tool_choice: { type: "tool", name: "write_report" },
  });

  async function plan(state: State) {
    const reply = await planner.invoke([
      system,
      new HumanMessage(
        `${state.question}\n\nBefore using any tool, list the searches you will run, in a few lines.`,
      ),
    ]);
    // The plan folds into the question's message, which ends the
    // conversation on the user's turn: Haiku refuses an assistant prefill.
    return {
      messages: [
        new HumanMessage(
          `${state.question}\n\nYour plan:\n${reply.text}\n\nCarry out the plan with the tools.`,
        ),
      ],
      usage: usageOf(reply),
    };
  }

  async function researchNode(state: State) {
    const reply = await researcher.invoke([system, ...state.messages]);
    return { messages: [reply], usage: usageOf(reply) };
  }

  const steps = (state: State) =>
    state.messages.filter((m) => m.getType() === "ai").length;

  function route(state: State) {
    const calls = lastReply(state)?.tool_calls ?? [];
    return calls.length > 0 && steps(state) < MAX_STEPS ? "tools" : "write";
  }

  async function toolsNode(state: State) {
    const { into, research: tools } = toolsOn();
    const calls = lastReply(state)?.tool_calls ?? [];
    const messages = [];
    for (const call of calls) {
      const { result } = await runTool(tools, call.name, call.args);
      messages.push(
        new ToolMessage({ content: result, tool_call_id: call.id ?? "" }),
      );
    }
    return {
      messages,
      findings: into.findings,
      toolCalls: calls.map((c) => ({ name: c.name, input: c.args })),
    };
  }

  async function writeNode(state: State) {
    // At the step limit the last reply may still ask for tools; answer each
    // call, so every tool use has its result before the next request.
    const unanswered = (lastReply(state)?.tool_calls ?? []).map(
      (c) =>
        new ToolMessage({
          content: "Not run: the step limit was reached.",
          tool_call_id: c.id ?? "",
        }),
    );
    const reply = await writer.invoke([
      system,
      ...state.messages,
      ...unanswered,
      new HumanMessage("Write the report now with write_report."),
    ]);
    const { into, write: tools } = toolsOn();
    const calls = reply.tool_calls ?? [];
    for (const call of calls) await runTool(tools, call.name, call.args);
    return {
      report: into.report,
      usage: usageOf(reply),
      toolCalls: calls.map((c) => ({ name: c.name, input: c.args })),
    };
  }

  return new StateGraph(State)
    .addNode("plan", plan)
    .addNode("research", researchNode)
    .addNode("tools", toolsNode)
    .addNode("write", writeNode)
    .addEdge(START, "plan")
    .addEdge("plan", "research")
    .addConditionalEdges("research", route, ["tools", "write"])
    .addEdge("tools", "research")
    .addEdge("write", END)
    .compile({ checkpointer });
}

/**
 * A Postgres address whose connections name the tenant. LangGraph makes its
 * own tables and connections, so src/lib/db.ts can't set it per query, and a
 * row without a tenant is refused. A pooled address refuses the option: use
 * the direct one.
 */
export function tenantUrl(address: string, tenant: string): string {
  const url = new URL(address);
  url.searchParams.set("options", `-c app.tenant=${tenant}`);
  return url.href;
}

/**
 * PostgresSaver when DATABASE_URL is a Postgres address, which keeps a thread
 * across processes, and MemorySaver otherwise, which keeps it for this one.
 */
export async function checkpointer(): Promise<{
  saver: BaseCheckpointSaver;
  durable: boolean;
  close(): Promise<void>;
}> {
  if (DATABASE_URL?.startsWith("postgres")) {
    const saver = PostgresSaver.fromConnString(
      tenantUrl(DATABASE_URL, CUSTOMER),
    );
    await saver.setup();
    return { saver, durable: true, close: () => saver.end() };
  }
  return { saver: new MemorySaver(), durable: false, close: async () => {} };
}

/**
 * Runs a topic on a thread: a new thread starts afresh, a thread with a node
 * still to run continues from there, and a finished thread is refused.
 */
export async function runLangGraph({
  topic,
  thread = randomUUID(),
  model = new ChatAnthropic({
    model: MODEL,
    apiKey: ANTHROPIC_API_KEY,
    maxRetries: 0,
  }),
  saver,
  tools,
}: {
  topic: Topic;
  thread?: string;
  model?: ChatModel;
  saver: BaseCheckpointSaver;
  tools?: ResearchToolOptions;
}): Promise<ResearchResult & { thread: string; resumed: boolean }> {
  const startedAt = Date.now();
  const graph = researchGraph({ model, checkpointer: saver, tools });
  const config = {
    configurable: { thread_id: thread },
    recursionLimit: MAX_STEPS * 2 + 5,
  };
  const saved = await graph.getState(config);
  const resumed = saved.next.length > 0;
  // A finished thread would carry its old conversation into a new run.
  if (!resumed && saved.values.question !== undefined) {
    throw new Error(`Thread ${thread} has already finished; use a new one.`);
  }
  const state = await graph.invoke(
    resumed ? null : { question: topic.question },
    config,
  );
  return {
    ...resultOf({
      framework: "langgraph",
      topic: topic.id,
      notebook: { findings: state.findings, report: state.report },
      toolCalls: state.toolCalls,
      usage: state.usage,
      startedAt,
    }),
    thread,
    resumed,
  };
}
