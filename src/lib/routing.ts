import { createAnthropic } from "@ai-sdk/anthropic";
import {
  APICallError,
  type LanguageModelV4,
  type LanguageModelV4Middleware,
} from "@ai-sdk/provider";
import { wrapLanguageModel } from "ai";

import { settings } from "@/lib/customer";
import { ANTHROPIC_API_KEY, OUTAGE } from "@/lib/env";
import { anthropic, type Provider } from "@/lib/providers";
import type { ProviderName, Route, Size, Task } from "@/lib/settings";
import { traced } from "@/lib/tracing";

export { allRoutes, TASKS } from "@/lib/settings";
export type { ProviderName, Route, Size, Task } from "@/lib/settings";

/** The providers behind the AI SDK. claude-cli is not one: it has no adapter. */
const PROVIDERS = { anthropic } satisfies Record<ProviderName, () => Provider>;

/** Each size's place in its provider's model list (providers.ts). */
const SIZE_INDEX = { small: 0, large: 1 } satisfies Record<Size, number>;

/**
 * Each task's routes, in order: the first answers, and each one after it
 * answers when the one before fails with a retryable error. They come from
 * the resolved settings (the defaults, the customer's overrides, ROUTES), so
 * routing reads nothing else.
 */
export const routes = settings.routes;

/** The model id a route stands for, from the provider's list. */
export function modelIdOf(route: Route): string {
  const [provider, size] = route.split("/") as [ProviderName, Size];
  return PROVIDERS[provider]().models[SIZE_INDEX[size]].id;
}

/**
 * What OUTAGE may name: a provider, or a model id from a provider's list.
 * An unknown value throws with the list instead of rehearsing nothing.
 */
export function checkOutage(raw: string | undefined): string | undefined {
  const value = raw?.trim();
  if (!value) return undefined;
  const names = (Object.keys(PROVIDERS) as ProviderName[]).flatMap(
    (provider) => [provider, ...PROVIDERS[provider]().models.map((m) => m.id)],
  );
  if (!names.includes(value)) {
    throw new Error(
      `OUTAGE has "${value}". It names a provider or a model: ${names.join(", ")}.`,
    );
  }
  return value;
}

/** The provider or model whose calls fail on purpose, checked at load. */
const outage = checkOutage(OUTAGE);

/**
 * Fails every call with a 503 before it reaches the network, as a provider
 * outage would, so the chain and the chat's error can be rehearsed. The
 * tracing around it records the failure and its reason.
 */
function simulatedOutage(id: string): LanguageModelV4Middleware {
  const fail = () => {
    throw new APICallError({
      message: `Simulated outage of ${id}`,
      url: `outage://${id}`,
      requestBodyValues: {},
      statusCode: 503,
      isRetryable: true,
    });
  };
  return {
    specificationVersion: "v4",
    wrapGenerate: async () => fail(),
    wrapStream: async () => fail(),
  };
}

let sdk: ReturnType<typeof createAnthropic> | undefined;
/** Each traced model, by provider and id, built once. */
const models = new Map<string, LanguageModelV4>();
/** Each task's chain, built once. */
const chains = new Map<Task, LanguageModelV4>();

/**
 * A provider's model through its AI SDK adapter, traced. The key is read at
 * the call, so a missing key fails there. When OUTAGE names the provider or
 * the model, every call fails with a 503 before the network.
 */
export function aiModel(provider: ProviderName, id: string): LanguageModelV4 {
  const key = `${provider}/${id}`;
  const down = outage === provider || outage === id;
  let model = models.get(key);
  if (!model) {
    sdk ??= createAnthropic({ apiKey: ANTHROPIC_API_KEY });
    const base = sdk(id);
    model = traced(
      down
        ? wrapLanguageModel({ model: base, middleware: simulatedOutage(id) })
        : base,
    );
    models.set(key, model);
  }
  return model;
}

/** A route's model, traced. */
export function modelOf(route: Route): LanguageModelV4 {
  return aiModel(route.split("/")[0] as ProviderName, modelIdOf(route));
}

/** The model for a task: its routes as one chain. */
export function modelFor(task: Task): LanguageModelV4 {
  let model = chains.get(task);
  if (!model) {
    model = chain(routes[task].map(modelOf));
    chains.set(task, model);
  }
  return model;
}

/**
 * Models as one, in order: each hands a call to the next, with the same
 * params, when it fails with a transient error before it returns. The
 * chain's modelId is its first model's; the model that answered is in the
 * response, and each one writes its own trace.
 */
export function chain(list: LanguageModelV4[]): LanguageModelV4 {
  return list.reduceRight((next, model) =>
    wrapLanguageModel({ model, middleware: fallbackTo(next) }),
  );
}

/** Forgets the built models, so each test starts clean. */
export function forgetModels(): void {
  models.clear();
  chains.clear();
}

/**
 * Whether a failure is worth another model: a retryable API error (408,
 * 429, 5xx, overloaded or a lost connection), and not when the caller
 * aborted. A bad request or a bad key would fail anywhere.
 */
function isTransient(error: unknown, signal: AbortSignal | undefined) {
  return (
    !signal?.aborted && APICallError.isInstance(error) && error.isRetryable
  );
}

/**
 * Sends a call that failed transiently to the next model: a generate that
 * rejects, or a stream that rejects before it starts. A stream that has
 * started has put part of a reply on the page, so it is passed on as it is.
 */
function fallbackTo(next: LanguageModelV4): LanguageModelV4Middleware {
  return {
    specificationVersion: "v4",
    async wrapGenerate({ doGenerate, params }) {
      try {
        return await doGenerate();
      } catch (error) {
        if (!isTransient(error, params.abortSignal)) throw error;
        return next.doGenerate(params);
      }
    },
    async wrapStream({ doStream, params }) {
      try {
        return await doStream();
      } catch (error) {
        if (!isTransient(error, params.abortSignal)) throw error;
        return next.doStream(params);
      }
    },
  };
}
