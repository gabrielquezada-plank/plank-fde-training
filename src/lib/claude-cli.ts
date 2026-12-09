import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

import { claudeCliEnv } from "@/lib/env";
import type { Completion, Message, Provider, Usage } from "@/lib/providers";

/**
 * Runs `claude` with the given arguments and yields its stdout line by line.
 * Tests pass a fake.
 */
export type RunCli = (args: string[]) => AsyncIterable<string>;

/**
 * A provider that answers through the Claude Code CLI (`claude -p`) on the
 * Claude Code subscription, for local testing and learning only. It is not
 * for production: Vercel has no `claude` CLI and no subscription.
 *
 * It sends text only. The CLI runs with no tools, no MCP servers and no
 * settings, so the model answers the conversation and nothing else. Its
 * models carry no price, because the subscription is not billed per token,
 * so the cost report names them as unpriced.
 */
export function claudeCli(options: { run?: RunCli } = {}): Provider {
  const run = options.run ?? runClaude;
  return {
    name: "claude-cli",
    models: [
      { id: "claude-haiku-5-5" },
      { id: "claude-sonnet-5-5" },
      { id: "claude-opus-5-5" },
    ],
    async stream(completion, onText) {
      const usage: Usage = { inputTokens: 0, outputTokens: 0 };
      let failure: string | undefined;
      for await (const line of run(cliArgs(completion))) {
        if (!line.trim()) continue;
        const event = JSON.parse(line);
        if (
          event.type === "stream_event" &&
          event.event?.type === "content_block_delta" &&
          event.event.delta?.type === "text_delta"
        ) {
          onText(event.event.delta.text);
        } else if (event.type === "result") {
          if (event.is_error) failure = String(event.result ?? event.subtype);
          const u = event.usage ?? {};
          usage.inputTokens =
            (u.input_tokens ?? 0) +
            (u.cache_creation_input_tokens ?? 0) +
            (u.cache_read_input_tokens ?? 0);
          usage.outputTokens = u.output_tokens ?? 0;
        }
      }
      if (failure) throw new Error(`claude CLI: ${failure}`);
      return usage;
    },
  };
}

/** The `claude -p` arguments for one completion. */
export function cliArgs(completion: Completion): string[] {
  return [
    "-p",
    prompt(completion.messages),
    "--model",
    completion.model,
    ...(completion.system ? ["--system-prompt", completion.system] : []),
    ...(completion.effort ? ["--effort", completion.effort] : []),
    "--tools",
    "",
    "--strict-mcp-config",
    "--setting-sources",
    "",
    "--no-session-persistence",
    "--output-format",
    "stream-json",
    "--include-partial-messages",
    "--verbose",
  ];
}

/**
 * `claude -p` takes one prompt, so earlier turns go in as a transcript before
 * the last message.
 */
function prompt(messages: Message[]): string {
  const last = messages.at(-1);
  if (!last || last.role !== "user") {
    throw new Error("The last message must be from the user.");
  }
  if (messages.length === 1) return last.content;
  const transcript = messages
    .slice(0, -1)
    .map((m) => `<${m.role}>\n${m.content}\n</${m.role}>`)
    .join("\n");
  return `The conversation so far:\n${transcript}\n\nReply to the user's next message:\n${last.content}`;
}

async function* runClaude(args: string[]): AsyncIterable<string> {
  const child = spawn("claude", args, {
    env: claudeCliEnv(),
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stderr = "";
  child.stderr.on("data", (chunk) => (stderr += chunk));
  const exited = new Promise<number | null>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });
  yield* createInterface({ input: child.stdout });
  const code = await exited;
  if (code !== 0) {
    throw new Error(
      `claude exited with ${code}: ${stderr.trim() || "no output"}`,
    );
  }
}
