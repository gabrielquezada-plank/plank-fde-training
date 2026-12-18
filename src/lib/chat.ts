import { createAnthropic } from "@ai-sdk/anthropic";
import {
  APICallError,
  type LanguageModelV4,
  type LanguageModelV4CallOptions,
} from "@ai-sdk/provider";
import { tool as sdkTool, type LanguageModel, type ToolSet } from "ai";

import { ANTHROPIC_API_KEY, CHAT_MODEL } from "@/lib/env";
import { anthropic } from "@/lib/providers";
import { type Tool } from "@/lib/tool";
import { customerTools } from "@/lib/tools";
import { traced } from "@/lib/tracing";

/**
 * How long, after a retryable failure of the main model, calls go straight
 * to the small model before the main one is tried again.
 */
const DOWN_MS = 60_000;

let sdk: ReturnType<typeof createAnthropic> | undefined;
/** Each model id's traced model, built once. */
const models = new Map<string, LanguageModelV4>();
/** The fallback model for each main model id, built once. */
const routes = new Map<string, LanguageModelV4>();
/** When each main model last failed with a retryable error, by id. */
const failedAt = new Map<string, number>();

/**
 * The web chat's model: CHAT_MODEL if set, otherwise the default model (the
 * first on the list) of the provider the terminal uses, through its AI SDK
 * adapter. "small" picks the provider's small model, the first on its list,
 * for background work such as extracting memories. The key is read at the
 * request, so a missing key fails there. Every call through it is traced.
 * A main model that fails with a retryable error (429, 5xx, overloaded or
 * a network error) before it answers is answered by the small model, unless
 * the main model is the small one already. Other errors are not retried,
 * so a bad request or a wrong model id fails as it should.
 */
export function chatModel(id = CHAT_MODEL): LanguageModel {
  const small = anthropic().models[0].id;
  const model = id === "small" ? small : id || small;
  if (model === small) return tracedModel(model);
  let route = routes.get(model);
  if (!route) {
    route = withFallback(model, small);
    routes.set(model, route);
  }
  return route;
}

/** The traced model for an id, built on first use. */
function tracedModel(id: string): LanguageModelV4 {
  let model = models.get(id);
  if (!model) {
    sdk ??= createAnthropic({ apiKey: ANTHROPIC_API_KEY });
    model = traced(sdk(id));
    models.set(id, model);
  }
  return model;
}

/** Forgets the cached models and the failures, so each test starts clean. */
export function forgetChatModels(): void {
  models.clear();
  routes.clear();
  failedAt.clear();
}

/**
 * Whether an error from the main model should be answered by the small one:
 * only a retryable API error (429, 5xx, overloaded, or a network failure),
 * and not when the caller has aborted. A retryable failure also marks the
 * main model as down for DOWN_MS.
 */
function shouldFallBack(
  mainId: string,
  error: unknown,
  signal: AbortSignal | undefined,
): boolean {
  if (signal?.aborted) return false;
  if (!APICallError.isInstance(error) || !error.isRetryable) return false;
  failedAt.set(mainId, Date.now());
  return true;
}

/** Whether the main model failed recently enough to skip it. */
function isDown(mainId: string): boolean {
  const at = failedAt.get(mainId);
  return at !== undefined && Date.now() - at < DOWN_MS;
}

/**
 * Answers a call with the small model when the main one fails with a
 * retryable error before it returns: a generate that rejects, or a stream
 * that rejects before it starts. While the main model is down, calls skip
 * it. A stream that fails midway is passed on as it is, not retried.
 */
function withFallback(mainId: string, smallId: string): LanguageModelV4 {
  const main = tracedModel(mainId);
  const small = tracedModel(smallId);
  return {
    specificationVersion: "v4",
    provider: main.provider,
    modelId: main.modelId,
    supportedUrls: main.supportedUrls,
    async doGenerate(options: LanguageModelV4CallOptions) {
      if (!isDown(mainId)) {
        try {
          return await main.doGenerate(options);
        } catch (error) {
          if (!shouldFallBack(mainId, error, options.abortSignal)) throw error;
        }
      }
      return small.doGenerate(options);
    },
    async doStream(options: LanguageModelV4CallOptions) {
      if (!isDown(mainId)) {
        try {
          return await main.doStream(options);
        } catch (error) {
          if (!shouldFallBack(mainId, error, options.abortSignal)) throw error;
        }
      }
      return small.doStream(options);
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
