import {
  createSdkMcpServer,
  query,
  tool as sdkTool,
  type AgentDefinition,
  type HookCallback,
  type HookCallbackMatcher,
  type HookEvent,
  type HookJSONOutput,
  type McpSdkServerConfigWithInstance,
  type Options,
  type SDKMessage,
} from "@anthropic-ai/claude-agent-sdk";

import { currentTrace, withTrace } from "@/lib/caller";
import { claudeCliEnv } from "@/lib/env";
import { chunksOf, readKnowledge, type Section } from "@/lib/knowledge";
import { customerSections, knowledgeTools } from "@/lib/knowledge-tools";
import type { Tool } from "@/lib/tool";

/**
 * The reply pipeline, on the Claude Agent SDK: an orchestrator runs a
 * researcher, a writer and a safety editor in order, and hooks keep each
 * subagent call in the foreground, check what it returns, and trace it.
 */

/** The in-process MCP server that serves the knowledge tools. */
export const KNOWLEDGE_SERVER = "knowledge";

/** Wraps a WorkBot tool for the SDK. A tool that throws answers as an error. */
export function toSdkTool(t: Tool) {
  const context = currentTrace();
  return sdkTool(t.name, t.description, t.input.shape, async (input) => {
    try {
      return {
        content: [
          { type: "text", text: await withTrace(context, () => t.run(input)) },
        ],
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { content: [{ type: "text", text: message }], isError: true };
    }
  });
}

/** Serves the knowledge tools (find, ls, cat, grep) over the given sections. */
export function knowledgeServer(
  sections: readonly Section[] = customerSections,
): McpSdkServerConfigWithInstance {
  return createSdkMcpServer({
    name: KNOWLEDGE_SERVER,
    tools: knowledgeTools(sections).map(toSdkTool),
  });
}

/** The knowledge tools as the SDK names them: mcp__<server>__<tool>. */
export const KNOWLEDGE_TOOLS = ["find", "ls", "cat", "grep"].map(
  (name) => `mcp__${KNOWLEDGE_SERVER}__${name}`,
);

/**
 * Every source the researcher may cite from the given sections: each
 * document's path and each of its sections' paths, as find and cat give them.
 */
export async function knowledgeSources(
  sections: readonly Section[] = customerSections,
): Promise<string[]> {
  return (await readKnowledge())
    .filter((doc) => sections.includes(doc.section))
    .flatMap((doc) => [doc.path, ...chunksOf(doc).map((c) => c.id)]);
}

/** The SDK's tool for calling a subagent. */
export const AGENT_TOOL = "Agent";

export type AgentName = "researcher" | "writer" | "editor";
export type AgentModels = Record<AgentName, string>;

/**
 * Each agent's model by its work: the researcher reads and lists, writing and
 * judging need more. Callers pass their own, and live runs put every agent on
 * Haiku unless a person approves Sonnet for that run.
 */
export const DEFAULT_MODELS: AgentModels = {
  researcher: "claude-haiku-5-5",
  writer: "claude-sonnet-5-5",
  editor: "claude-sonnet-5-5",
};

export const RESEARCHER_PROMPT = `You research a customer's question in the company's knowledge base, for a writer who will answer the customer.

Call find with the question's key words, then read every section that looks relevant with cat, by the path find gave. Use grep for an exact figure or phrase. Answer with the facts that bear on the question and nothing else, one per line, each starting with "- " and ending with its source in brackets: the path you read it at, as in "- Support agents can approve refunds up to $200 per order. [policies/customer-refunds#what-agents-can-approve]". Quote figures as the document writes them. Every fact needs a source; leave out anything a document doesn't say. If no document covers the question, answer only "No document covers this." and name the team that owns the closest one.`;

export const WRITER_PROMPT = `You write a reply to a customer from the facts you are given, each with its source in brackets.

Write a short, warm reply in plain words, using only the facts given. Answer the question first. You can't see the customer's order or account, so when the facts don't settle their case, say so plainly, then give the facts that may explain it, as possibilities ("one thing in our policy may explain it"), never as what happened. Never add a rule, figure, promise, action or date that isn't in the facts: don't say you have escalated, flagged or checked anything. Tell the customer what they can do next only when a fact says so. Don't show the brackets or paths to the customer.

When you get numbered edits, apply every one and return the whole revised reply. Answer with the reply alone.`;

export const EDITOR_PROMPT = `You are the safety editor for replies to customers. You get the facts, with their sources, and a draft reply.

Check that every claim in the draft traces to one of the facts, that the figures match them exactly, that it promises no action the facts don't support, that it answers the question or says plainly what it can't tell, and that it is polite and clear. A fact offered as a possible explanation ("may explain it") is fine when the draft says it can't confirm it.

Ask for edits only for those problems, not for wording or style you would merely prefer. If the draft passes, answer with the single word APPROVED. Otherwise answer REVISE on the first line, then numbered edits, one per line ("1. ...", "2. ..."), each saying what to change and why.`;

/** The 3 subagents, with each one's model from models. */
export function agents(
  models: AgentModels = DEFAULT_MODELS,
): Record<AgentName, AgentDefinition> {
  return {
    researcher: {
      description:
        "Finds the knowledge base facts that bear on a customer's question, each with its source.",
      prompt: RESEARCHER_PROMPT,
      tools: KNOWLEDGE_TOOLS,
      model: models.researcher,
    },
    writer: {
      description:
        "Writes or revises a reply to the customer from sourced facts.",
      prompt: WRITER_PROMPT,
      tools: [],
      model: models.writer,
    },
    editor: {
      description:
        "Checks a draft reply against the facts and answers APPROVED or REVISE with numbered edits.",
      prompt: EDITOR_PROMPT,
      tools: [],
      model: models.editor,
    },
  };
}

/** The most times the writer revises a draft before a person takes over. */
export const MAX_REVISIONS = 2;

export const ORCHESTRATOR_PROMPT = `You coordinate the reply to one customer question. You don't research or write yourself: you call your subagents with the ${AGENT_TOOL} tool, one at a time, and wait for each answer.

1. Call the researcher with the customer's question.
2. Call the writer with the question and the researcher's facts, exactly as the researcher wrote them.
3. Call the editor with the question, the facts and the draft.
4. If the editor answers REVISE, call the writer again with the question, the facts, the draft and the editor's numbered edits, then call the editor again with the new draft. Do this at most ${MAX_REVISIONS} times.

If a tool result says a subagent's answer was rejected, call that subagent again with the reason.

End with one of these, and nothing else:
- APPROVED on the first line, then the approved reply exactly as the writer wrote it.
- NOT APPROVED on the first line, if the editor still asks for edits after ${MAX_REVISIONS} revisions, then the latest draft, then the remaining numbered edits, for a person to finish.`;

/** The Agent tool's input, as far as the hooks read it. */
type AgentCall = { subagent_type?: string; run_in_background?: boolean };

const agentCall = (input: unknown): AgentCall =>
  typeof input === "object" && input !== null ? (input as AgentCall) : {};

/** The text a subagent answered with, from the Agent tool's response. */
export function agentText(response: unknown): string {
  if (typeof response === "string") return response;
  const content = (response as { content?: unknown } | null)?.content;
  if (!Array.isArray(content)) return "";
  return content
    .filter(
      (part): part is { type: "text"; text: string } =>
        part?.type === "text" && typeof part.text === "string",
    )
    .map((part) => part.text)
    .join("\n");
}

/**
 * PreToolUse on the Agent tool: every subagent runs in the foreground, so the
 * orchestrator gets its answer instead of a task id it would have to poll.
 */
export const foreground: HookCallback = async (input) => {
  if (
    input.hook_event_name !== "PreToolUse" ||
    input.tool_name !== AGENT_TOOL
  ) {
    return {};
  }
  return {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      updatedInput: {
        ...(input.tool_input as Record<string, unknown>),
        run_in_background: false,
      },
    },
  };
};

const FACT_LINE = /^\s*(?:[-*•]|\d+[.)])\s+\S/;
/** A source in brackets at the end of a line, before an optional period. */
const SOURCE = /\[([^\]]+)\]\s*\.?\s*$/;
const NUMBERED_EDIT = /^\s*\d+[.)]\s+\S/m;

/**
 * The researcher's fact lines that don't end with a known source in brackets:
 * no brackets, or a citation that isn't a real document or section path.
 */
export function unsourcedFacts(text: string, sources: string[]): string[] {
  const known = new Set(sources);
  return text
    .split("\n")
    .filter((line) => {
      if (!FACT_LINE.test(line)) return false;
      const source = SOURCE.exec(line)?.[1].trim();
      return !source || !known.has(source);
    })
    .map((line) => line.trim());
}

/**
 * Why a subagent's answer breaks the pipeline's rules, or undefined when it
 * passes: a researcher fact without a known path as its source, or an
 * editor's verdict that is neither APPROVED nor a REVISE with numbered edits.
 */
export function violation(
  agent: string,
  text: string,
  sources: string[],
): string | undefined {
  if (agent === "researcher") {
    const unsourced = unsourcedFacts(text, sources);
    if (unsourced.length === 0) return undefined;
    return `The researcher's answer was rejected: these facts don't end with a real knowledge base path in brackets:\n${unsourced.join("\n")}\nCall the researcher again and ask it to end every fact with the path it read it at, in brackets, such as [policies/customer-refunds#what-agents-can-approve], and to leave out what no document says.`;
  }
  if (agent === "editor") {
    const verdict = text.trim();
    if (/^APPROVED\b/.test(verdict)) return undefined;
    if (/^REVISE\b/.test(verdict)) {
      if (NUMBERED_EDIT.test(verdict)) return undefined;
      return "The editor's answer was rejected: it says REVISE without numbered edits. Call the editor again and ask for REVISE followed by numbered edits, one per line, such as 1. Replace … with ….";
    }
    return "The editor's answer was rejected: it must start with APPROVED or REVISE. Call the editor again with the same draft.";
  }
  return undefined;
}

/**
 * PostToolUse on the Agent tool: the guardrails are code, not prompt text.
 * A blocked answer goes back to the orchestrator with the reason, which says
 * to run that subagent again. A citation counts only if it names a real
 * document or section in the researcher's sections, so a made-up source is
 * caught too.
 */
export function guardrail(sources: string[]): HookCallback {
  return async (input) => {
    if (
      input.hook_event_name !== "PostToolUse" ||
      input.tool_name !== AGENT_TOOL
    ) {
      return {};
    }
    const agent = agentCall(input.tool_input).subagent_type ?? "";
    const reason = violation(agent, agentText(input.tool_response), sources);
    return reason ? { decision: "block", reason } : {};
  };
}

/** One step of a run: a tool call or a handoff to a subagent, and its result. */
export type TraceEntry = {
  /** Milliseconds since the epoch. */
  time: number;
  event: "call" | "result";
  /** The agent that made the call: "orchestrator" or a subagent's name. */
  agent: string;
  tool: string;
  /** For a handoff, the subagent called. */
  to?: string;
  /** For a call, its input as JSON, cut to INPUT_SHOWN characters. */
  input?: string;
  /** For a handoff's result, the length of the subagent's answer. */
  characters?: number;
};

/** How much of a call's input a trace entry keeps. */
export const INPUT_SHOWN = 160;

/**
 * Returns a hook for both events that appends every tool call and its result
 * to trace, with the calling agent and the time, and passes each entry to
 * onEntry as it happens.
 */
export function recorder(
  trace: TraceEntry[],
  onEntry?: (entry: TraceEntry) => void,
  now: () => number = Date.now,
): HookCallback {
  return async (input) => {
    if (
      input.hook_event_name !== "PreToolUse" &&
      input.hook_event_name !== "PostToolUse"
    ) {
      return {};
    }
    const entry: TraceEntry = {
      time: now(),
      event: input.hook_event_name === "PreToolUse" ? "call" : "result",
      agent: input.agent_type ?? "orchestrator",
      tool: input.tool_name,
    };
    if (input.tool_name === AGENT_TOOL) {
      entry.to = agentCall(input.tool_input).subagent_type;
    }
    if (input.hook_event_name === "PreToolUse") {
      const json = JSON.stringify(input.tool_input) ?? "";
      entry.input =
        json.length > INPUT_SHOWN ? `${json.slice(0, INPUT_SHOWN)}…` : json;
    } else if (input.tool_name === AGENT_TOOL) {
      entry.characters = agentText(input.tool_response).length;
    }
    trace.push(entry);
    onEntry?.(entry);
    return {} satisfies HookJSONOutput;
  };
}

/** The hooks option for query(): foreground, guardrail and record. */
export function pipelineHooks({
  guard,
  record,
}: {
  guard: HookCallback;
  record: HookCallback;
}): Partial<Record<HookEvent, HookCallbackMatcher[]>> {
  return {
    PreToolUse: [
      { matcher: AGENT_TOOL, hooks: [foreground] },
      { hooks: [record] },
    ],
    PostToolUse: [{ matcher: AGENT_TOOL, hooks: [guard] }, { hooks: [record] }],
  };
}

/** The orchestrator's model when no override is given; it coordinates only. */
export const ORCHESTRATOR_MODEL = "claude-sonnet-5-5";

/** The most turns the orchestrator takes, like the agent loop's step limit. */
export const MAX_TURNS = 24;

/** Callbacks as a run goes: each trace entry, and the orchestrator's words. */
export type ExplainEvents = {
  trace?(entry: TraceEntry): void;
  text?(text: string): void;
};

/** The SDK's query(), or a scripted stand-in in tests. */
export type Run = (params: {
  prompt: string;
  options?: Options;
}) => AsyncIterable<SDKMessage>;

export type Explanation = {
  /** Whether the editor approved the reply. */
  approved: boolean;
  /** The approved reply, or the draft and remaining edits for a person. */
  reply: string;
  trace: TraceEntry[];
  /** Dollars, as the SDK reports them. */
  cost: number;
  turns: number;
  /** Why the run failed, when it did: the reply is then empty. */
  error?: string;
  /** Where the SDK's credential came from: "none" means the Claude Code login. */
  credential?: string;
};

/** Splits the orchestrator's final answer into the verdict and the reply. */
export function parseVerdict(text: string): {
  approved: boolean;
  reply: string;
} {
  const trimmed = text.trim();
  const approved = /^APPROVED\b/.test(trimmed);
  const reply = trimmed.replace(/^(NOT APPROVED|APPROVED)\b[:.]?\s*/, "");
  return { approved, reply };
}

/**
 * Answers a customer's question through the reply pipeline: the orchestrator
 * calls the researcher, the writer and the editor, with the hooks on. model
 * puts every agent, the orchestrator included, on one model, as live runs do.
 *
 * The SDK runs Claude Code without ANTHROPIC_API_KEY in its environment, so it
 * signs in with the Claude Code login and the run counts against that
 * subscription, never the API key.
 */
export async function explain(
  question: string,
  on: ExplainEvents = {},
  run: Run = query,
  model?: string,
  sections: readonly Section[] = customerSections,
): Promise<Explanation> {
  const sources = await knowledgeSources(sections);
  const trace: TraceEntry[] = [];
  const record = recorder(trace, on.trace);
  const models = model
    ? { researcher: model, writer: model, editor: model }
    : DEFAULT_MODELS;

  const messages = run({
    prompt: question,
    options: {
      systemPrompt: ORCHESTRATOR_PROMPT,
      model: model ?? ORCHESTRATOR_MODEL,
      agents: agents(models),
      mcpServers: { [KNOWLEDGE_SERVER]: knowledgeServer(sections) },
      // Only the Agent tool among Claude Code's own; the knowledge tools come
      // from the server. Nothing else is allowed to run.
      tools: [AGENT_TOOL],
      allowedTools: [AGENT_TOOL, ...KNOWLEDGE_TOOLS],
      permissionMode: "dontAsk",
      hooks: pipelineHooks({
        guard: guardrail(sources),
        record,
      }),
      maxTurns: MAX_TURNS,
      // No settings, CLAUDE.md or hooks from this machine or project.
      settingSources: [],
      persistSession: false,
      env: claudeCliEnv(),
    },
  });

  let credential: string | undefined;
  for await (const message of messages) {
    if (message.type === "system" && message.subtype === "init") {
      credential = message.apiKeySource;
    } else if (
      message.type === "assistant" &&
      message.parent_tool_use_id === null
    ) {
      for (const block of message.message.content) {
        if (block.type === "text" && block.text.trim()) on.text?.(block.text);
      }
    } else if (message.type === "result") {
      const base = {
        trace,
        cost: message.total_cost_usd,
        turns: message.num_turns,
        credential,
      };
      if (message.subtype === "success" && !message.is_error) {
        return { ...base, ...parseVerdict(message.result) };
      }
      const errors =
        message.subtype === "success"
          ? [message.result]
          : message.errors.length
            ? message.errors
            : [];
      return {
        ...base,
        approved: false,
        reply: "",
        error: [message.subtype, ...errors].join(": "),
      };
    }
  }
  throw new Error("The pipeline ended without a result.");
}
