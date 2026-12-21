import { createAnthropic } from "@ai-sdk/anthropic";
import {
  APICallError,
  type LanguageModelV4,
  type LanguageModelV4Middleware,
} from "@ai-sdk/provider";
import { wrapLanguageModel } from "ai";

import { ANTHROPIC_API_KEY, OUTAGE, ROUTES } from "@/lib/env";
import { anthropic, type Provider } from "@/lib/providers";
import { traced } from "@/lib/tracing";

/** The jobs WorkBot gives a model. Every call site names one. */
export const TASKS = [
  "chat",
  "generate",
  "research",
  "summarize",
  "extract",
  "triage",
  "read",
  "judge",
] as const;
export type Task = (typeof TASKS)[number];

/** The providers behind the AI SDK. claude-cli is not one: it has no adapter. */
const PROVIDERS = { anthropic } satisfies Record<string, () => Provider>;
export type ProviderName = keyof typeof PROVIDERS;

/** Each size's place in its provider's model list (providers.ts). */
const SIZES = { small: 0, large: 1 } as const;
export type Size = keyof typeof SIZES;

/** A provider and a size, such as anthropic/small. */
export type Route = `${ProviderName}/${Size}`;

/** Every route there is, for checking ROUTES at run time. */
export const allRoutes = (Object.keys(PROVIDERS) as ProviderName[]).flatMap(
  (provider) =>
    (Object.keys(SIZES) as Size[]).map((size): Route => `${provider}/${size}`),
);

/**
 * Each task's routes, in order: the first answers, and each one after it
 * answers when the one before fails with a retryable error. Every task runs
 * on the small model, by choice (decided 2026-12-21).
 */
const TABLE: Record<Task, Route[]> = {
  chat: ["anthropic/small"],
  generate: ["anthropic/small"],
  research: ["anthropic/small"],
  summarize: ["anthropic/small"],
  extract: ["anthropic/small"],
  triage: ["anthropic/small"],
  read: ["anthropic/small"],
  judge: ["anthropic/small"],
};

/**
 * The table with ROUTES applied: comma-separated task=route pairs, each of
 * which replaces its task's first route and keeps the rest behind it. A pair
 * that names no task or no route, or a task named twice, throws with the
 * lists of both rather than falling back to a default. Empty means no
 * override.
 */
export function withOverrides(
  table: Record<Task, Route[]>,
  raw: string | undefined,
): Record<Task, Route[]> {
  const result = { ...table };
  const seen = new Set<string>();
  for (const pair of (raw ?? "").split(",")) {
    if (!pair.trim()) continue;
    const [task, route, ...rest] = pair.trim().split("=");
    if (
      rest.length > 0 ||
      !(TASKS as readonly string[]).includes(task) ||
      !(allRoutes as string[]).includes(route) ||
      seen.has(task)
    ) {
      throw new Error(
        `ROUTES has "${pair.trim()}". Each pair is task=route, once per task. Tasks: ${TASKS.join(", ")}. Routes: ${allRoutes.join(", ")}.`,
      );
    }
    seen.add(task);
    result[task as Task] = [route as Route, ...table[task as Task].slice(1)];
  }
  return result;
}

/** The routing table, checked when this module loads. */
export const routes = withOverrides(TABLE, ROUTES);

/** The model id a route stands for, from the provider's list. */
export function modelIdOf(route: Route): string {
  const [provider, size] = route.split("/") as [ProviderName, Size];
  return PROVIDERS[provider]().models[SIZES[size]].id;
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
