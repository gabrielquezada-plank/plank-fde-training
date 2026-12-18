import type {
  Options,
  PreToolUseHookInput,
  SDKMessage,
} from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";

import { runClaude, toolCallCounter } from "@/lib/frameworks/claude";
import { INSTRUCTIONS, MAX_STEPS } from "@/lib/frameworks/researcher";

const pre = (tool_name: string, tool_input: unknown): PreToolUseHookInput => ({
  session_id: "s1",
  transcript_path: "/t",
  cwd: "/",
  hook_event_name: "PreToolUse",
  tool_name,
  tool_input,
  tool_use_id: "t1",
});
const signal = { signal: new AbortController().signal };

const topic = {
  id: "refunds",
  question: "What can support refund without escalating?",
  sources: ["policies/customer-refunds"],
};

describe("toolCallCounter", () => {
  it("logs and counts every call, by the tool's own name", async () => {
    const lines: string[] = [];
    const { hook, calls } = toolCallCounter((line) => lines.push(line));
    await hook(
      pre("mcp__research__web_search", { query: "refunds" }),
      "t1",
      signal,
    );
    await hook(
      pre("mcp__research__save_finding", { claim: "c", source: "s" }),
      "t2",
      signal,
    );
    expect(calls).toEqual([
      { name: "web_search", input: { query: "refunds" } },
      { name: "save_finding", input: { claim: "c", source: "s" } },
    ]);
    expect(lines[0]).toBe('1. web_search {"query":"refunds"}');
  });
});

describe("runClaude", () => {
  it("offers only the server's 4 tools, bypasses permissions, caps turns, and stays off the API key", async () => {
    let seen: Options | undefined;
    const run = ({ options }: { prompt: string; options?: Options }) => {
      seen = options;
      return (async function* (): AsyncGenerator<SDKMessage> {
        await options?.hooks?.PreToolUse?.[0].hooks[0](
          pre("mcp__research__web_search", { query: "refunds" }),
          "t1",
          signal,
        );
        yield {
          type: "result",
          subtype: "success",
          is_error: false,
          result: "Done.",
          total_cost_usd: 0.004,
          usage: {
            input_tokens: 1000,
            cache_read_input_tokens: 200000,
            cache_creation_input_tokens: 15000,
            output_tokens: 2000,
          },
        } as unknown as SDKMessage;
      })();
    };

    // The scripted run never calls write_report, so the run has no report.
    await expect(runClaude({ topic, run })).rejects.toThrow(
      "The claude run wrote no report.",
    );
    expect(seen).toMatchObject({
      systemPrompt: INSTRUCTIONS,
      model: "claude-haiku-5-5",
      tools: [],
      allowedTools: [
        "mcp__research__web_search",
        "mcp__research__read_url",
        "mcp__research__save_finding",
        "mcp__research__write_report",
      ],
      permissionMode: "bypassPermissions",
      maxTurns: MAX_STEPS,
      settingSources: [],
    });
    expect(Object.keys(seen?.mcpServers ?? {})).toEqual(["research"]);
    expect(seen?.env).not.toHaveProperty("ANTHROPIC_API_KEY");
  });

  it("fails loudly when the SDK reports an error", async () => {
    const run = () =>
      (async function* (): AsyncGenerator<SDKMessage> {
        yield {
          type: "result",
          subtype: "error_max_turns",
          is_error: true,
          errors: [],
        } as unknown as SDKMessage;
      })();
    await expect(runClaude({ topic, run })).rejects.toThrow(
      "The claude run failed: error_max_turns.",
    );
  });
});
