import { createAnthropic } from "@ai-sdk/anthropic";
import { tool as sdkTool, type LanguageModel, type ToolSet } from "ai";

import { ANTHROPIC_API_KEY, CHAT_MODEL } from "@/lib/env";
import { anthropic } from "@/lib/providers";
import { registry, type Tool } from "@/lib/tools";

/**
 * The web chat's model: CHAT_MODEL if set, otherwise the default model (the
 * first on the list) of the provider the terminal uses, through its AI SDK
 * adapter. The key is read at the request, so a missing key fails there.
 */
export function chatModel(id = CHAT_MODEL): LanguageModel {
  const model = id || anthropic().models[0].id;
  return createAnthropic({ apiKey: ANTHROPIC_API_KEY })(model);
}

/** Maps registry tools into the AI SDK's shape, keyed by name. */
export function toChatTools(tools: Tool[]): ToolSet {
  return Object.fromEntries(
    tools.map((t) => [
      t.name,
      sdkTool({
        description: t.description,
        inputSchema: t.input,
        execute: (input: unknown) => t.run(input),
      }),
    ]),
  );
}

/** The Day 7 registry, shared with the terminal. */
export const chatTools = toChatTools(registry());
