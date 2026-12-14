import type {
  HookInput,
  HookJSONOutput,
  Options,
  SDKMessage,
} from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";

import {
  explain,
  MAX_TURNS,
  parseVerdict,
  type Run,
  type TraceEntry,
} from "@/lib/explainer";
import type { Policy } from "@/lib/policies";

const POLICIES = [
  { slug: "customer-refunds", title: "Customer refunds" },
] as Policy[];

const FACTS =
  "- Support agents can approve refunds up to $200 per order. [customer-refunds]\n- Larger refunds need the support lead. [customer-refunds]";
const DRAFT =
  "Hi! Our support team can refund up to $200 per order on its own; the rest needs the support lead's approval, which we've asked for.";

/** One subagent call: who is called and what it answers. */
type Step = { agent: string; text: string };

/**
 * A scripted run: for each step it fires the hooks explain() registered, as
 * the SDK does around an Agent call, then ends with the given result. It
 * records what it was called with and what the hooks answered.
 */
function scripted(steps: Step[], result: Record<string, unknown>) {
  const seen = {
    options: undefined as Options | undefined,
    prompt: "",
    outputs: [] as HookJSONOutput[],
  };
  const fire = async (
    event: "PreToolUse" | "PostToolUse",
    input: HookInput,
  ) => {
    for (const matcher of seen.options?.hooks?.[event] ?? []) {
      if (matcher.matcher && matcher.matcher !== "Agent") continue;
      for (const hook of matcher.hooks) {
        seen.outputs.push(
          await hook(input, "t1", { signal: new AbortController().signal }),
        );
      }
    }
  };
  const run: Run = async function* ({ prompt, options }) {
    seen.prompt = prompt;
    seen.options = options;
    yield {
      type: "system",
      subtype: "init",
      apiKeySource: "none",
    } as SDKMessage;
    for (const { agent, text } of steps) {
      yield {
        type: "assistant",
        parent_tool_use_id: null,
        message: { content: [{ type: "text", text: `Calling the ${agent}.` }] },
      } as SDKMessage;
      const base = {
        session_id: "s",
        transcript_path: "/t",
        cwd: "/",
        tool_name: "Agent",
        tool_use_id: "t1",
        tool_input: { description: agent, prompt: "…", subagent_type: agent },
      };
      await fire("PreToolUse", { ...base, hook_event_name: "PreToolUse" });
      await fire("PostToolUse", {
        ...base,
        hook_event_name: "PostToolUse",
        tool_response: { content: [{ type: "text", text }] },
      });
    }
    yield { type: "result", total_cost_usd: 0.0123, ...result } as SDKMessage;
  };
  return { run, seen };
}

const handoffs = (trace: TraceEntry[]) =>
  trace.filter((e) => e.event === "call").map((e) => e.to);

describe("explain", () => {
  it("returns an approved reply with the trace, cost and turns", async () => {
    const { run, seen } = scripted(
      [
        // The first answer has an unsourced fact; the guardrail sends it back.
        { agent: "researcher", text: "- Refunds take 3 days." },
        { agent: "researcher", text: FACTS },
        { agent: "writer", text: DRAFT },
        { agent: "editor", text: "APPROVED" },
      ],
      {
        subtype: "success",
        is_error: false,
        num_turns: 9,
        result: `APPROVED\n\n${DRAFT}`,
      },
    );
    const traced: TraceEntry[] = [];
    const said: string[] = [];

    const result = await explain(
      "Why was my refund only $200 when I paid $250?",
      { trace: (e) => traced.push(e), text: (t) => said.push(t) },
      run,
      undefined,
      POLICIES,
    );

    expect(result).toMatchObject({
      approved: true,
      reply: DRAFT,
      cost: 0.0123,
      turns: 9,
      credential: "none",
    });
    expect(result.error).toBeUndefined();
    expect(handoffs(result.trace)).toEqual([
      "researcher",
      "researcher",
      "writer",
      "editor",
    ]);
    expect(traced).toEqual(result.trace);
    expect(said[0]).toBe("Calling the researcher.");
    // The guardrail blocked the unsourced answer, and only that one.
    const blocks = seen.outputs.filter(
      (o) => "decision" in o && o.decision === "block",
    );
    expect(blocks).toHaveLength(1);
    expect(seen.prompt).toContain("$250");
  });

  it("returns NOT APPROVED with the draft and remaining edits after 2 revisions", async () => {
    const revise = "REVISE\n1. Name the support lead.";
    const { run } = scripted(
      [
        { agent: "researcher", text: FACTS },
        { agent: "writer", text: DRAFT },
        { agent: "editor", text: revise },
        { agent: "writer", text: DRAFT },
        { agent: "editor", text: revise },
        { agent: "writer", text: DRAFT },
        { agent: "editor", text: revise },
      ],
      {
        subtype: "success",
        is_error: false,
        num_turns: 15,
        result: `NOT APPROVED\n\n${DRAFT}\n\n1. Name the support lead.`,
      },
    );

    const result = await explain("Why $200?", {}, run, undefined, POLICIES);

    expect(result.approved).toBe(false);
    expect(result.reply).toBe(`${DRAFT}\n\n1. Name the support lead.`);
    expect(handoffs(result.trace).filter((a) => a === "editor")).toHaveLength(
      3,
    );
    expect(result.turns).toBe(15);
  });

  it("reports a run that hits the turn limit as an error with no reply", async () => {
    const { run } = scripted([{ agent: "researcher", text: FACTS }], {
      subtype: "error_max_turns",
      is_error: true,
      num_turns: MAX_TURNS,
      errors: [],
    });

    const result = await explain("Why $200?", {}, run, undefined, POLICIES);

    expect(result).toMatchObject({
      approved: false,
      reply: "",
      error: "error_max_turns",
      turns: MAX_TURNS,
    });
    expect(handoffs(result.trace)).toEqual(["researcher"]);
  });

  it("throws when the run ends without a result", async () => {
    const run: Run = async function* () {};
    await expect(explain("Why?", {}, run, undefined, POLICIES)).rejects.toThrow(
      "without a result",
    );
  });

  it("puts every agent on the given model, and keeps the API key out", async () => {
    const { run, seen } = scripted([], {
      subtype: "success",
      is_error: false,
      num_turns: 1,
      result: "APPROVED\n\nHi.",
    });
    await explain("Why?", {}, run, "claude-haiku-5-5", POLICIES);

    const options = seen.options!;
    expect(options.model).toBe("claude-haiku-5-5");
    expect(Object.values(options.agents!).map((a) => a.model)).toEqual([
      "claude-haiku-5-5",
      "claude-haiku-5-5",
      "claude-haiku-5-5",
    ]);
    expect(options.maxTurns).toBe(24);
    expect(options.settingSources).toEqual([]);
    expect(options.env).not.toHaveProperty("ANTHROPIC_API_KEY");
    expect(Object.keys(options.mcpServers!)).toEqual(["knowledge"]);
  });
});

describe("parseVerdict", () => {
  it("reads APPROVED, NOT APPROVED and an answer with neither", () => {
    expect(parseVerdict("APPROVED\n\nHi.")).toEqual({
      approved: true,
      reply: "Hi.",
    });
    expect(parseVerdict("NOT APPROVED\nDraft.\n1. Edit.")).toEqual({
      approved: false,
      reply: "Draft.\n1. Edit.",
    });
    expect(parseVerdict("Something else.")).toEqual({
      approved: false,
      reply: "Something else.",
    });
  });
});
