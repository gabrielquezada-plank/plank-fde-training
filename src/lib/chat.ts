import { createAnthropic } from "@ai-sdk/anthropic";
import { type LanguageModelV4 } from "@ai-sdk/provider";
import { tool as sdkTool, type LanguageModel, type ToolSet } from "ai";

import { ANTHROPIC_API_KEY, CHAT_MODEL } from "@/lib/env";
import { anthropic } from "@/lib/providers";
import { type Tool } from "@/lib/tool";
import { customerTools } from "@/lib/tools";
import { traced } from "@/lib/tracing";

/**
 * The web chat's model: CHAT_MODEL if set, otherwise the default model (the
 * first on the list) of the provider the terminal uses, through its AI SDK
 * adapter. "small" picks the provider's small model, the first on its list,
 * for background work such as extracting memories. The key is read at the
 * request, so a missing key fails there. Every call through it is traced.
 * A main model that throws before it answers is retried once on the small
 * model, unless the main model is the small one already.
 */
export function chatModel(id = CHAT_MODEL): LanguageModel {
  const small = anthropic().models[0].id;
  const model = id === "small" ? small : id || small;
  const sdk = createAnthropic({ apiKey: ANTHROPIC_API_KEY });
  const main = traced(sdk(model));
  if (model === small) return main;
  return withFallback(main, traced(sdk(small)));
}

/**
 * Answers a call with the small model when the main one throws before it
 * returns: a generate that rejects, or a stream that rejects before it
 * starts. A stream that fails midway is passed on as it is, not retried.
 */
function withFallback(
  main: LanguageModelV4,
  small: LanguageModelV4,
): LanguageModelV4 {
  return {
    specificationVersion: "v4",
    provider: main.provider,
    modelId: main.modelId,
    supportedUrls: main.supportedUrls,
    async doGenerate(options) {
      try {
        return await main.doGenerate(options);
      } catch {
        return small.doGenerate(options);
      }
    },
    async doStream(options) {
      try {
        return await main.doStream(options);
      } catch {
        return small.doStream(options);
      }
    },
  };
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

/**
 * The public web chat's tools: the customer set, which reads only the
 * customer sections of the knowledge base, with no notes or web search.
 */
export const chatTools = toChatTools(customerTools());
