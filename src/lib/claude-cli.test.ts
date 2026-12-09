import { describe, expect, it } from "vitest";

import { claudeCli, cliArgs, cliEnv } from "@/lib/claude-cli";
import { claudeCliEnv } from "@/lib/env";

/** Lines shaped like `claude -p --output-format stream-json` output. */
function fakeRun(lines: object[], calls: string[][] = []) {
  return async function* (args: string[]) {
    calls.push(args);
    for (const line of lines) yield JSON.stringify(line);
  };
}

const delta = (text: string) => ({
  type: "stream_event",
  event: {
    type: "content_block_delta",
    delta: { type: "text_delta", text },
  },
});

describe("claudeCli()", () => {
  it("streams text deltas in order and reads usage from the result", async () => {
    const provider = claudeCli({
      run: fakeRun([
        { type: "system", subtype: "init", apiKeySource: "none" },
        delta("Bl"),
        delta("ue."),
        { type: "assistant", message: {} },
        {
          type: "result",
          subtype: "success",
          is_error: false,
          result: "Blue.",
          usage: {
            input_tokens: 2,
            cache_creation_input_tokens: 10,
            cache_read_input_tokens: 30,
            output_tokens: 6,
          },
        },
      ]),
    });
    let text = "";
    const usage = await provider.stream(
      {
        model: "claude-haiku-5-5",
        messages: [{ role: "user", content: "Sky?" }],
      },
      { text: (d) => (text += d) },
    );
    expect(text).toBe("Blue.");
    expect(usage).toEqual({ inputTokens: 42, outputTokens: 6 });
  });

  it("throws the CLI's error result", async () => {
    const provider = claudeCli({
      run: fakeRun([
        {
          type: "result",
          subtype: "error",
          is_error: true,
          result: "Not logged in",
        },
      ]),
    });
    await expect(
      provider.stream(
        { model: "x", messages: [{ role: "user", content: "hi" }] },
        { text: () => {} },
      ),
    ).rejects.toThrow("claude CLI: Not logged in");
  });

  it("has no prices, so the cost report names its models", () => {
    expect(claudeCli().models.every((m) => m.price === undefined)).toBe(true);
  });
});

describe("cliArgs", () => {
  it("runs with no tools, MCP servers, settings or saved session", () => {
    const args = cliArgs({
      model: "claude-haiku-5-5",
      system: "Answer in one word.",
      effort: "low",
      messages: [{ role: "user", content: "Sky?" }],
    });
    expect(args.slice(0, 2)).toEqual(["-p", "Sky?"]);
    expect(args).toEqual(
      expect.arrayContaining([
        "--model",
        "claude-haiku-5-5",
        "--system-prompt",
        "Answer in one word.",
        "--effort",
        "low",
        "--strict-mcp-config",
        "--no-session-persistence",
      ]),
    );
    expect(args[args.indexOf("--tools") + 1]).toBe("");
    expect(args[args.indexOf("--setting-sources") + 1]).toBe("");
  });

  it("puts earlier turns in the prompt as a transcript", () => {
    const [, prompt] = cliArgs({
      model: "m",
      messages: [
        { role: "user", content: "My name is Ana." },
        { role: "assistant", content: "Hi Ana." },
        { role: "user", content: "What is my name?" },
      ],
    });
    expect(prompt).toContain("<user>\nMy name is Ana.\n</user>");
    expect(prompt).toContain("<assistant>\nHi Ana.\n</assistant>");
    expect(prompt.endsWith("What is my name?")).toBe(true);
  });
});

describe("cliEnv", () => {
  it("passes maxTokens as Claude Code's output limit", () => {
    expect(cliEnv({ model: "m", maxTokens: 50, messages: [] })).toEqual({
      CLAUDE_CODE_MAX_OUTPUT_TOKENS: "50",
    });
    expect(cliEnv({ model: "m", messages: [] })).toEqual({});
  });
});

describe("claudeCliEnv", () => {
  it("leaves out the API key, so the CLI uses the subscription", () => {
    process.env.ANTHROPIC_API_KEY = "sk-test";
    try {
      expect(claudeCliEnv().ANTHROPIC_API_KEY).toBeUndefined();
    } finally {
      delete process.env.ANTHROPIC_API_KEY;
    }
  });
});
