import { createAnthropic } from "@ai-sdk/anthropic";
import {
  APICallError,
  type LanguageModelV4,
  type LanguageModelV4CallOptions,
} from "@ai-sdk/provider";

import { ANTHROPIC_API_KEY, ROUTES } from "@/lib/env";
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

let sdk: ReturnType<typeof createAnthropic> | undefined;
/** Each traced model, by provider and id, built once. */
const models = new Map<string, LanguageModelV4>();
/** Each task's chain, built once. */
const chains = new Map<Task, LanguageModelV4>();
/** When each model last failed with a retryable error, by id. */
const failedAt = new Map<string, number>();

/**
 * A provider's model through its AI SDK adapter, traced. The key is read at
 * the call, so a missing key fails there.
 */
export function aiModel(provider: ProviderName, id: string): LanguageModelV4 {
  const key = `${provider}/${id}`;
  let model = models.get(key);
  if (!model) {
    sdk ??= createAnthropic({ apiKey: ANTHROPIC_API_KEY });
    model = traced(sdk(id));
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
 * Models as one, in order: each answers a call when the one before fails with
 * a retryable error before it returns. The chain's modelId is its first
 * model's.
 */
export function chain(list: LanguageModelV4[]): LanguageModelV4 {
  return list.reduceRight((next, model) => withFallback(model, next));
}

/** Forgets the built models and the failures, so each test starts clean. */
export function forgetModels(): void {
  models.clear();
  chains.clear();
  failedAt.clear();
}

/**
 * How long, after a retryable failure of a model, calls skip it and go
 * straight to the next one before it is tried again.
 */
const DOWN_MS = 60_000;

/**
 * Whether an error should go to the next model: only a retryable API error
 * (429, 5xx, overloaded, or a network failure), and not when the caller has
 * aborted. A retryable failure also marks the model as down for DOWN_MS.
 */
function shouldFallBack(
  id: string,
  error: unknown,
  signal: AbortSignal | undefined,
): boolean {
  if (signal?.aborted) return false;
  if (!APICallError.isInstance(error) || !error.isRetryable) return false;
  failedAt.set(id, Date.now());
  return true;
}

/** Whether a model failed recently enough to skip it. */
function isDown(id: string): boolean {
  const at = failedAt.get(id);
  return at !== undefined && Date.now() - at < DOWN_MS;
}

/**
 * Answers a call with the next model when the first fails with a retryable
 * error before it returns: a generate that rejects, or a stream that rejects
 * before it starts. While the first is down, calls skip it. A stream that
 * fails midway is passed on as it is, not retried.
 */
function withFallback(
  first: LanguageModelV4,
  next: LanguageModelV4,
): LanguageModelV4 {
  return {
    specificationVersion: "v4",
    provider: first.provider,
    modelId: first.modelId,
    supportedUrls: first.supportedUrls,
    async doGenerate(options: LanguageModelV4CallOptions) {
      if (!isDown(first.modelId)) {
        try {
          return await first.doGenerate(options);
        } catch (error) {
          if (!shouldFallBack(first.modelId, error, options.abortSignal)) {
            throw error;
          }
        }
      }
      return next.doGenerate(options);
    },
    async doStream(options: LanguageModelV4CallOptions) {
      if (!isDown(first.modelId)) {
        try {
          return await first.doStream(options);
        } catch (error) {
          if (!shouldFallBack(first.modelId, error, options.abortSignal)) {
            throw error;
          }
        }
      }
      return next.doStream(options);
    },
  };
}
