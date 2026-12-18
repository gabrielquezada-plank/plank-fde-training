import {
  createSdkMcpServer,
  query,
  type HookCallback,
  type HookJSONOutput,
} from "@anthropic-ai/claude-agent-sdk";

import { claudeCliEnv } from "@/lib/env";
import { type Run, toSdkTool } from "@/lib/explainer";
import {
  INSTRUCTIONS,
  MAX_STEPS,
  MODEL,
  resultOf,
  type ResearchResult,
  type Topic,
} from "@/lib/frameworks/researcher";
import { notebook, researchTools } from "@/lib/frameworks/tools";

/**
 * The research agent on the Claude Agent SDK: the shared tools become an
 * in-process MCP server, and the SDK owns the loop. A PreToolUse hook logs
 * and counts every call.
 */

const SERVER = "research";
const PREFIX = `mcp__${SERVER}__`;

/** A PreToolUse hook and the calls it has seen, in a closure. */
export function toolCallCounter(log?: (line: string) => void) {
  const calls: ResearchResult["toolCalls"] = [];
  const hook: HookCallback = async (input) => {
    if (input.hook_event_name === "PreToolUse") {
      const name = input.tool_name.replace(PREFIX, "");
      calls.push({ name, input: input.tool_input });
      log?.(`${calls.length}. ${name} ${JSON.stringify(input.tool_input)}`);
    }
    return {} satisfies HookJSONOutput;
  };
  return { hook, calls };
}

/**
 * Runs a topic. The SDK runs Claude Code without ANTHROPIC_API_KEY, so it
 * signs in with the Claude Code login: the run counts against that
 * subscription, not the API key. Its dollars are still priced from the usage
 * at the API's prices, as for every framework, and the SDK's own total comes
 * back beside them to check the arithmetic.
 */
export async function runClaude({
  topic,
  run = query,
  log,
}: {
  topic: Topic;
  run?: Run;
  log?: (line: string) => void;
}): Promise<ResearchResult & { sdkDollars: number }> {
  const startedAt = Date.now();
  const into = notebook();
  const tools = researchTools(into);
  const counter = toolCallCounter(log);

  const messages = run({
    prompt: topic.question,
    options: {
      // A string replaces the SDK's minimal default prompt entirely.
      systemPrompt: INSTRUCTIONS,
      model: MODEL,
      // No built-in tool (files, shell, web): only the server's 4.
      tools: [],
      mcpServers: {
        [SERVER]: createSdkMcpServer({
          name: SERVER,
          tools: tools.map(toSdkTool),
        }),
      },
      allowedTools: tools.map((t) => `${PREFIX}${t.name}`),
      permissionMode: "bypassPermissions",
      allowDangerouslySkipPermissions: true,
      hooks: { PreToolUse: [{ hooks: [counter.hook] }] },
      maxTurns: MAX_STEPS,
      // No settings, CLAUDE.md or hooks from this machine or project.
      settingSources: [],
      persistSession: false,
      env: claudeCliEnv(),
    },
  });

  for await (const message of messages) {
    if (message.type !== "result") continue;
    if (message.subtype !== "success" || message.is_error) {
      throw new Error(`The claude run failed: ${message.subtype}.`);
    }
    const u = message.usage;
    return {
      ...resultOf({
        framework: "claude",
        topic: topic.id,
        notebook: into,
        toolCalls: counter.calls,
        usage: {
          input: u.input_tokens,
          cacheRead: u.cache_read_input_tokens,
          cacheWrite: u.cache_creation_input_tokens,
          output: u.output_tokens,
        },
        startedAt,
      }),
      sdkDollars: message.total_cost_usd,
    };
  }
  throw new Error("The claude run ended without a result.");
}
