import { createAnthropic } from "@ai-sdk/anthropic";
import {
  Agent,
  type InputGuardrail,
  type Model,
  run,
  setTracingDisabled,
  tool,
} from "@openai/agents";
import { aisdk } from "@openai/agents-extensions/ai-sdk";

import { ANTHROPIC_API_KEY } from "@/lib/env";
import {
  INSTRUCTIONS,
  MAX_STEPS,
  MODEL,
  resultOf,
  type ResearchResult,
  type Topic,
} from "@/lib/frameworks/researcher";
import { notebook, researchTools } from "@/lib/frameworks/tools";
import { type CallUsage } from "@/lib/providers";
import { type Tool } from "@/lib/tool";

/**
 * The research agent on the OpenAI Agents SDK, run on Claude Haiku through
 * the SDK's AI SDK adapter: a Researcher that searches, reads and saves hands
 * off to a Writer that only writes the report. An input guardrail holds the
 * research desk's remit as code and refuses anything else before any model
 * call. No OpenAI model or key is used anywhere.
 */

// Tracing exports to OpenAI's backend, which needs an OpenAI key.
setTracingDisabled(true);

/** The research desk's remit: a question must name one of these. */
export const remit = [
  "order",
  "shipping",
  "delivery",
  "refund",
  "return",
  "invoice",
  "vendor",
  "supplier",
  "payment",
  "purchase",
  "carrier",
  "claim",
  "warehouse",
  "stock",
  "customer",
  "support",
  "cancellation",
  "damage",
  "policy",
  "approval",
] as const;

const REMIT = new RegExp(`\\b(${remit.join("|")})(s|es|d|ed|ing)?\\b`, "i");

/** Whether a question names a subject in the remit. */
export const onRemit = (text: string) => REMIT.test(text);

/** Runs before any model call, and stops the run when it trips. */
export const remitGuardrail: InputGuardrail = {
  name: "remit",
  runInParallel: false,
  execute: async ({ input }) => {
    const text = typeof input === "string" ? input : JSON.stringify(input);
    return {
      tripwireTriggered: !onRemit(text),
      outputInfo: {
        remit: "order, shipping, refund, invoice, vendor and more",
      },
    };
  },
};

const WRITER = `You are WorkBot's report writer. The conversation holds a researcher's findings and the documents they read. Call write_report once with a short report in Markdown: answer the question first, then the details, citing each source by its title. Use only what the conversation says.`;

/** The Researcher hands off by calling a tool named after the Writer. */
const HANDOFF = `\n\nYou do not write the report. When you have saved enough findings, transfer to the Writer, who writes it.`;

/** A shared tool as an Agents SDK tool, recording each call. */
function agentsTool(t: Tool, calls: ResearchResult["toolCalls"]) {
  return tool({
    name: t.name,
    description: t.description,
    parameters: t.input,
    execute: async (input) => {
      calls.push({ name: t.name, input });
      return t.run(input);
    },
  });
}

export function researchAgents(model: Model) {
  const into = notebook();
  const calls: ResearchResult["toolCalls"] = [];
  const all = researchTools(into).map((t) => agentsTool(t, calls));
  const writer = new Agent({
    name: "Writer",
    instructions: WRITER,
    model,
    tools: all.filter((t) => t.name === "write_report"),
    modelSettings: { toolChoice: "write_report" },
    // The report is the tool's job; its result ends the run.
    toolUseBehavior: "stop_on_first_tool",
  });
  const researcher = new Agent({
    name: "Researcher",
    instructions: INSTRUCTIONS + HANDOFF,
    model,
    tools: all.filter((t) => t.name !== "write_report"),
    handoffs: [writer],
    inputGuardrails: [remitGuardrail],
  });
  return { researcher, into, calls };
}

export const haiku = (): Model =>
  aisdk(createAnthropic({ apiKey: ANTHROPIC_API_KEY })(MODEL));

/** A token count from a response's details, one object or one per request. */
function detail(details: unknown, key: string): number {
  return [details ?? []].flat().reduce<number>((sum, d) => {
    const value = (d as Record<string, unknown>)[key];
    return sum + (typeof value === "number" ? value : 0);
  }, 0);
}

export async function runOpenAI({
  topic,
  model = haiku(),
}: {
  topic: Topic;
  model?: Model;
}): Promise<ResearchResult> {
  const startedAt = Date.now();
  const { researcher, into, calls } = researchAgents(model);
  const result = await run(researcher, topic.question, { maxTurns: MAX_STEPS });
  return resultOf({
    framework: "openai",
    topic: topic.id,
    notebook: into,
    toolCalls: calls,
    usage: result.rawResponses
      .map((r) => r.usage)
      .reduce<CallUsage>(
        (sum, u) => {
          const cacheRead = detail(u.inputTokensDetails, "cached_tokens");
          const cacheWrite = detail(u.inputTokensDetails, "cache_write_tokens");
          return {
            input: sum.input + u.inputTokens - cacheRead - cacheWrite,
            cacheRead: sum.cacheRead + cacheRead,
            cacheWrite: sum.cacheWrite + cacheWrite,
            output: sum.output + u.outputTokens,
          };
        },
        { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 },
      ),
    startedAt,
  });
}
