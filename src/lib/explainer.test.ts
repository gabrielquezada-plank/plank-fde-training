import type {
  HookCallback,
  PostToolUseHookInput,
  PreToolUseHookInput,
} from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";

import {
  agents,
  agentText,
  foreground,
  guardrail,
  INPUT_SHOWN,
  KNOWLEDGE_SERVER,
  KNOWLEDGE_TOOLS,
  knowledgeSources,
  knowledgeServer,
  ORCHESTRATOR_PROMPT,
  pipelineHooks,
  recorder,
  unsourcedFacts,
  type TraceEntry,
  toSdkTool,
} from "@/lib/explainer";
import { withTrace } from "@/lib/caller";
import { knowledgeTools } from "@/lib/knowledge-tools";

const base = { session_id: "s1", transcript_path: "/t", cwd: "/" };
const signal = { signal: new AbortController().signal };

const pre = (
  tool_name: string,
  tool_input: unknown,
  agent_type?: string,
): PreToolUseHookInput => ({
  ...base,
  hook_event_name: "PreToolUse",
  tool_name,
  tool_input,
  tool_use_id: "t1",
  ...(agent_type && { agent_type, agent_id: "a1" }),
});

/** An Agent call to a subagent that answered with text. */
const post = (subagent: string, text: string): PostToolUseHookInput => ({
  ...base,
  hook_event_name: "PostToolUse",
  tool_name: "Agent",
  tool_input: { description: "d", prompt: "p", subagent_type: subagent },
  tool_response: { agentId: "a1", content: [{ type: "text", text }] },
  tool_use_id: "t1",
});

const run = (
  hook: HookCallback,
  input: PreToolUseHookInput | PostToolUseHookInput,
) => hook(input, "t1", signal);

const SOURCES = [
  "policies/customer-refunds",
  "policies/customer-refunds#what-agents-can-approve",
  "faq/refund-timing",
];
const guard = guardrail(SOURCES);

const SOURCED = `- Support agents can approve refunds up to $200 per order. [policies/customer-refunds#what-agents-can-approve]
- Larger refunds need the support lead. [policies/customer-refunds]`;

describe("foreground", () => {
  it("sets run_in_background: false on an Agent call, keeping the rest", async () => {
    const input = {
      description: "Research",
      prompt: "Why $200?",
      subagent_type: "researcher",
      run_in_background: true,
    };
    expect(await run(foreground, pre("Agent", input))).toEqual({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        updatedInput: { ...input, run_in_background: false },
      },
    });
  });

  it("leaves other tools alone", async () => {
    expect(await run(foreground, pre("Read", { file_path: "/x" }))).toEqual({});
  });
});

describe("guardrail", () => {
  it("blocks a researcher answer with an unsourced fact, naming it", async () => {
    const output = await run(
      guard,
      post("researcher", `${SOURCED}\n- Refunds always arrive within 3 days.`),
    );
    expect(output).toMatchObject({ decision: "block" });
    expect((output as { reason: string }).reason).toMatch(
      /Refunds always arrive within 3 days[\s\S]*Call the researcher again/,
    );
  });

  it("blocks a fact whose citation isn't a real path", async () => {
    const output = await run(
      guard,
      post("researcher", `${SOURCED}\n- Refunds take 3 days. [refund-faq]`),
    );
    expect(output).toMatchObject({ decision: "block" });
    expect((output as { reason: string }).reason).toContain(
      "Refunds take 3 days. [refund-faq]",
    );
  });

  it("blocks a made-up section, an old-style slug and a path outside the sections", async () => {
    for (const source of [
      "policies/customer-refunds#refunds-in-one-day",
      "customer-refunds",
      "people/sick-leave",
    ]) {
      const output = await run(
        guard,
        post("researcher", `- A fact. [${source}]`),
      );
      expect(output, source).toMatchObject({ decision: "block" });
    }
  });

  it("passes a researcher answer whose facts are all sourced", async () => {
    expect(await run(guard, post("researcher", SOURCED))).toEqual({});
    expect(
      await run(guard, post("researcher", "No document covers this.")),
    ).toEqual({});
  });

  it("blocks an editor's REVISE without numbered edits", async () => {
    const output = await run(
      guard,
      post("editor", "REVISE\nThe tone is a bit cold, and the figure is off."),
    );
    expect(output).toMatchObject({ decision: "block" });
    expect((output as { reason: string }).reason).toMatch(
      /numbered edits[\s\S]*Call the editor again/,
    );
  });

  it("passes APPROVED and a REVISE with numbered edits", async () => {
    expect(await run(guard, post("editor", "APPROVED"))).toEqual({});
    expect(
      await run(
        guard,
        post(
          "editor",
          "REVISE\n1. Say $200, not $250.\n2. Name the support lead.",
        ),
      ),
    ).toEqual({});
  });

  it("blocks an editor answer that is neither verdict", async () => {
    expect(await run(guard, post("editor", "Looks good to me!"))).toMatchObject(
      { decision: "block" },
    );
  });

  it("doesn't check the writer", async () => {
    expect(await run(guard, post("writer", "- An unsourced bullet"))).toEqual(
      {},
    );
  });
});

describe("unsourcedFacts and agentText", () => {
  it("finds fact lines without a known slug at the end", () => {
    expect(
      unsourcedFacts(
        "Facts:\n- A. [a]\n* B.\n1. C [c].\n2. D [d] and more.\n3. E [e]\nA closing note.",
        ["a", "c", "d"],
      ),
    ).toEqual(["* B.", "2. D [d] and more.", "3. E [e]"]);
  });

  it("reads a string or the content parts of an Agent response", () => {
    expect(agentText("plain")).toBe("plain");
    expect(
      agentText({
        content: [
          { type: "text", text: "one" },
          { type: "image" },
          { type: "text", text: "two" },
        ],
      }),
    ).toBe("one\ntwo");
    expect(agentText(undefined)).toBe("");
  });
});

describe("record", () => {
  it("traces each call and result with its agent and time, and handoffs", async () => {
    const trace: TraceEntry[] = [];
    const seen: TraceEntry[] = [];
    let clock = 1000;
    const record = recorder(
      trace,
      (e) => seen.push(e),
      () => clock++,
    );

    await run(record, pre("Agent", { subagent_type: "researcher" }));
    await run(
      record,
      pre("mcp__knowledge__find", { query: "refund" }, "researcher"),
    );
    await run(record, post("researcher", SOURCED));

    expect(trace).toEqual([
      {
        time: 1000,
        event: "call",
        agent: "orchestrator",
        tool: "Agent",
        to: "researcher",
        input: '{"subagent_type":"researcher"}',
      },
      {
        time: 1001,
        event: "call",
        agent: "researcher",
        tool: "mcp__knowledge__find",
        input: '{"query":"refund"}',
      },
      {
        time: 1002,
        event: "result",
        agent: "orchestrator",
        tool: "Agent",
        to: "researcher",
        characters: SOURCED.length,
      },
    ]);
    expect(seen).toEqual(trace);
  });

  it("cuts a long input to INPUT_SHOWN characters", async () => {
    const trace: TraceEntry[] = [];
    await run(
      recorder(trace),
      pre("Agent", { subagent_type: "writer", prompt: "x".repeat(500) }),
    );
    expect(trace[0].input).toHaveLength(INPUT_SHOWN + 1);
    expect(trace[0].input?.endsWith("…")).toBe(true);
  });
});

describe("the pipeline's setup", () => {
  it("defines researcher, writer and editor, only the researcher with tools", () => {
    const defined = agents();
    expect(defined.researcher).toMatchObject({
      tools: KNOWLEDGE_TOOLS,
      model: "claude-haiku-5-5",
    });
    expect(defined.writer).toMatchObject({
      tools: [],
      model: "claude-sonnet-5-5",
    });
    expect(defined.editor).toMatchObject({
      tools: [],
      model: "claude-sonnet-5-5",
    });
    expect(defined.researcher.prompt).toMatch(/source in brackets/);
    expect(defined.editor.prompt).toMatch(
      /APPROVED[\s\S]*REVISE[\s\S]*numbered/,
    );
  });

  it("lets every model be chosen, such as all Haiku for a live run", () => {
    const haiku = "claude-haiku-5-5";
    const defined = agents({ researcher: haiku, writer: haiku, editor: haiku });
    expect(Object.values(defined).map((a) => a.model)).toEqual([
      haiku,
      haiku,
      haiku,
    ]);
  });

  it("the orchestrator's prompt is the workflow, with at most 2 revisions", () => {
    expect(ORCHESTRATOR_PROMPT).toMatch(/researcher[\s\S]*writer[\s\S]*editor/);
    expect(ORCHESTRATOR_PROMPT).toMatch(/at most 2 times/);
    expect(ORCHESTRATOR_PROMPT).toMatch(/^- APPROVED/m);
    expect(ORCHESTRATOR_PROMPT).toMatch(/^- NOT APPROVED/m);
  });

  it("keeps the caller's role for a tool the SDK calls outside the request", async () => {
    const whole = () => toSdkTool(knowledgeTools()[1]);
    const asViewer = withTrace({ role: "viewer" }, whole);
    // Called here, with no context, as from the SDK's own callback.
    expect(await asViewer.handler({ path: "" }, {})).not.toHaveProperty(
      "isError",
    );
    expect(await whole().handler({ path: "" }, {})).toMatchObject({
      isError: true,
    });
  });

  it("serves the knowledge tools over an in-process server named knowledge", () => {
    const server = knowledgeServer();
    expect(server).toMatchObject({ type: "sdk", name: KNOWLEDGE_SERVER });
    expect(KNOWLEDGE_TOOLS).toEqual([
      "mcp__knowledge__find",
      "mcp__knowledge__ls",
      "mcp__knowledge__cat",
      "mcp__knowledge__grep",
    ]);
  });

  it("puts foreground and guardrail on Agent calls and record on every call", () => {
    const record = recorder([]);
    const hooks = pipelineHooks({ guard, record });
    expect(hooks.PreToolUse).toEqual([
      { matcher: "Agent", hooks: [foreground] },
      { hooks: [record] },
    ]);
    expect(hooks.PostToolUse).toEqual([
      { matcher: "Agent", hooks: [guard] },
      { hooks: [record] },
    ]);
  });
});

describe("knowledgeSources", () => {
  it("lists the customer sections' documents and their sections, and nothing else", async () => {
    const sources = await knowledgeSources();
    expect(sources).toContain("policies/customer-refunds");
    expect(sources).toContain(
      "policies/customer-refunds#what-agents-can-approve",
    );
    expect(sources).toContain("faq/returns");
    expect(sources.some((s) => /^(manuals|it|people)\//.test(s))).toBe(false);
  });
});
