import { AsyncLocalStorage } from "node:async_hooks";

import type {
  LanguageModelV4,
  LanguageModelV4Middleware,
  LanguageModelV4StreamPart,
  LanguageModelV4Usage,
} from "@ai-sdk/provider";
import { wrapLanguageModel } from "ai";
import { io } from "next/cache";
import { z } from "zod";

import { query } from "@/lib/db";
import { callCost } from "@/lib/providers";

/**
 * A trace of every model call: what it cost, how long it took, whether it
 * failed, and whom it was for. The record is made where WorkBot builds the
 * model, so no call site records anything itself. Traces keep counts only,
 * never the prompt or the reply, so the table holds no personal data.
 */

/** Who a call is for and what it's for, set once at the top of a request. */
export type TraceContext = {
  /** Whom the cost is charged to: a visitor's id, api, admin, workflow… */
  tenant: string;
  /** What the call does: chat, intake, extract… */
  name: string;
  /** The prompt and its version, such as workbot/system@1. */
  prompt?: string;
};

const store = new AsyncLocalStorage<TraceContext>();

/** Outside any withTrace, such as in a script: charged to nobody in particular. */
const UNTRACED: TraceContext = { tenant: "unknown", name: "call" };

/**
 * Runs fn with a trace context that every model call inside reads, through
 * everything it awaits. A nested withTrace keeps what it doesn't set, so a
 * route can name a call without repeating its tenant.
 */
export function withTrace<T>(context: Partial<TraceContext>, fn: () => T): T {
  const parent = store.getStore() ?? UNTRACED;
  return store.run({ ...parent, ...context }, fn);
}

/** The trace context of the code running now. */
export function currentTrace(): TraceContext {
  return store.getStore() ?? UNTRACED;
}

export type TraceRecord = TraceContext & {
  model: string;
  /** All input tokens, cached ones included. */
  input: number;
  output: number;
  /** Input tokens read from the prompt cache. */
  cached: number;
  /** Undefined when the model has no published price. */
  dollars?: number;
  ms: number;
  ok: boolean;
  error?: string;
};

/**
 * Keeps one call's record. It never throws into the call: a tracing
 * failure is logged, and the reply still goes out.
 */
export async function recordTrace(record: TraceRecord): Promise<void> {
  try {
    await query(
      `insert into traces
         (tenant, name, prompt, model, input, output, cached, dollars, ms, ok, error)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        record.tenant.slice(0, 200),
        record.name.slice(0, 100),
        record.prompt?.slice(0, 200) ?? null,
        record.model.slice(0, 100),
        Math.round(record.input),
        Math.round(record.output),
        Math.round(record.cached),
        record.dollars ?? null,
        Math.round(record.ms),
        record.ok,
        record.error?.slice(0, 500) ?? null,
      ],
    );
  } catch (error) {
    console.error("recordTrace:", error);
  }
}

/** The usage's tokens, split by how the cache served the input. */
function tokensOf(usage: LanguageModelV4Usage | undefined) {
  const total = usage?.inputTokens.total ?? 0;
  const cacheRead = usage?.inputTokens.cacheRead ?? 0;
  const cacheWrite = usage?.inputTokens.cacheWrite ?? 0;
  return {
    input: total,
    cacheRead,
    cacheWrite,
    uncached: usage?.inputTokens.noCache ?? total - cacheRead - cacheWrite,
    output: usage?.outputTokens.total ?? 0,
  };
}

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/**
 * Builds a call's record. The context comes in from the call's start: a
 * stream finishes after its request may have returned, when the store
 * could be gone.
 */
function recordOf(
  context: TraceContext,
  modelId: string,
  started: number,
  usage: LanguageModelV4Usage | undefined,
  error?: unknown,
): TraceRecord {
  const tokens = tokensOf(usage);
  return {
    ...context,
    model: modelId,
    input: tokens.input,
    output: tokens.output,
    cached: tokens.cacheRead,
    dollars: callCost(modelId, {
      input: tokens.uncached,
      cacheRead: tokens.cacheRead,
      cacheWrite: tokens.cacheWrite,
      output: tokens.output,
    }),
    ms: performance.now() - started,
    ok: error === undefined,
    error: error === undefined ? undefined : messageOf(error),
  };
}

const tracing: LanguageModelV4Middleware = {
  specificationVersion: "v4",
  async wrapGenerate({ doGenerate, model }) {
    const context = currentTrace();
    const started = performance.now();
    try {
      const result = await doGenerate();
      await recordTrace(
        recordOf(context, model.modelId, started, result.usage),
      );
      return result;
    } catch (error) {
      await recordTrace(
        recordOf(context, model.modelId, started, undefined, error),
      );
      throw error;
    }
  },
  async wrapStream({ doStream, model }) {
    const context = currentTrace();
    const started = performance.now();
    let result;
    try {
      result = await doStream();
    } catch (error) {
      // The stream never started: record it as it throws.
      await recordTrace(
        recordOf(context, model.modelId, started, undefined, error),
      );
      throw error;
    }
    let usage: LanguageModelV4Usage | undefined;
    let failure: unknown;
    // The call completed once its finish part arrived, even if the reader
    // cancels after that.
    let finished = false;
    // Recorded once, however the stream ends: finished, errored upstream
    // (with or without an error part), or cancelled by its reader.
    let recorded = false;
    // Set when the caller cancels. Cancelling the upstream reader resolves a
    // pending read with done, so the pull sees the end before cancel() can
    // record; the pull leaves the record to cancel().
    let cancelled = false;
    // An error part or upstream error is a failure; a cancel is one only
    // when the finish part never arrived.
    const outcome = () =>
      failure ??
      (cancelled && !finished ? new Error("stream cancelled") : undefined);
    const record = (error?: unknown) => {
      if (recorded) return Promise.resolve();
      recorded = true;
      return recordTrace(
        recordOf(context, model.modelId, started, usage, error),
      );
    };
    const reader = result.stream.getReader();
    const stream = new ReadableStream<LanguageModelV4StreamPart>({
      async pull(controller) {
        let next: ReadableStreamReadResult<LanguageModelV4StreamPart>;
        try {
          next = await reader.read();
        } catch (error) {
          // The provider's stream errored midway. Pass the error on. An
          // error with no reason is still a failure, not a success.
          await record(failure ?? error ?? new Error("stream error"));
          controller.error(error);
          return;
        }
        if (next.done) {
          // A cancelled stream is already closed, and cancel() records it
          // once the upstream has settled.
          if (cancelled) return;
          await record(outcome());
          controller.close();
          return;
        }
        const part = next.value;
        if (part.type === "finish") {
          usage = part.usage;
          finished = true;
        }
        // A stream can also fail midway, with an error part.
        if (part.type === "error" && failure === undefined) {
          failure = part.error ?? "stream error";
        }
        controller.enqueue(part);
      },
      async cancel(reason) {
        cancelled = true;
        // Stop the upstream first: the trace insert is a database round trip
        // the provider should not wait for.
        try {
          await reader.cancel(reason);
        } catch (error) {
          // The upstream failed to cancel: that error is the call's outcome.
          await record(failure ?? error ?? new Error("stream error"));
          throw error;
        }
        await record(outcome());
      },
    });
    return { ...result, stream };
  },
};

/** A model whose every call, generated or streamed, is traced. */
export function traced(model: LanguageModelV4): LanguageModelV4 {
  return wrapLanguageModel({ model, middleware: tracing });
}

// The summary the admin page shows.

const number = z.coerce.number();

const Totals = z.object({
  calls: number,
  errors: number,
  dollars: number,
  cached: number,
  p50: number.nullable(),
  p95: number.nullable(),
});

const ByTenant = z.object({
  tenant: z.string(),
  calls: number,
  dollars: number,
});

const ByPrompt = z.object({
  prompt: z.string(),
  calls: number,
  dollars: number,
  p50: number,
});

export const Trace = z.object({
  id: z.uuid(),
  createdAt: z
    .union([z.iso.datetime(), z.date()])
    .transform((value) =>
      typeof value === "string" ? value : value.toISOString(),
    ),
  tenant: z.string(),
  name: z.string(),
  prompt: z.string().nullable(),
  model: z.string(),
  input: number,
  output: number,
  cached: number,
  dollars: number.nullable(),
  ms: number,
  ok: z.boolean(),
  error: z.string().nullable(),
});
export type Trace = z.output<typeof Trace>;

export type TraceSummary = z.output<typeof Totals> & {
  hours: number;
  byTenant: z.output<typeof ByTenant>[];
  byPrompt: z.output<typeof ByPrompt>[];
  latest: Trace[];
};

/**
 * The last hours of calls: the count, the errors, what they cost, the
 * cached input, and the median and 95th-percentile latency, with spend by
 * tenant, spend and latency by prompt version, and the latest calls.
 */
export async function traceSummary(
  hours = 24,
  latest = 30,
): Promise<TraceSummary> {
  await io();
  const since = `created_at > now() - $1::double precision * interval '1 hour'`;
  const [totals] = await query(
    `select count(*) as calls,
       count(*) filter (where not ok) as errors,
       coalesce(sum(dollars), 0) as dollars,
       coalesce(sum(cached), 0) as cached,
       percentile_cont(0.5) within group (order by ms) as p50,
       percentile_cont(0.95) within group (order by ms) as p95
     from traces where ${since}`,
    [hours],
  );
  const byTenant = await query(
    `select tenant, count(*) as calls, coalesce(sum(dollars), 0) as dollars
     from traces where ${since}
     group by tenant order by dollars desc, calls desc, tenant`,
    [hours],
  );
  const byPrompt = await query(
    `select prompt, count(*) as calls, coalesce(sum(dollars), 0) as dollars,
       percentile_cont(0.5) within group (order by ms) as p50
     from traces where ${since} and prompt is not null
     group by prompt order by prompt`,
    [hours],
  );
  const rows = await query(
    `select id, created_at as "createdAt", tenant, name, prompt, model, input,
       output, cached, dollars, ms, ok, error
     from traces where ${since}
     order by created_at desc, seq desc limit $2`,
    [hours, latest],
  );
  return {
    hours,
    ...Totals.parse(totals),
    byTenant: byTenant.map((row) => ByTenant.parse(row)),
    byPrompt: byPrompt.map((row) => ByPrompt.parse(row)),
    latest: rows.map((row) => Trace.parse(row)),
  };
}

const Spend = z.object({
  calls: number,
  dollars: number,
  p95: number.nullable(),
});
export type Spend = z.output<typeof Spend>;

/**
 * The calls under one trace context since a moment: how many, what they
 * cost, and the 95th-percentile latency in milliseconds (null with no
 * calls). A context without a prompt matches only calls without one.
 */
export async function spend(
  context: TraceContext,
  since: Date,
): Promise<Spend> {
  const [row] = await query(
    `select count(*) as calls,
       coalesce(sum(dollars), 0) as dollars,
       percentile_cont(0.95) within group (order by ms) as p95
     from traces
     where tenant = $1 and name = $2 and prompt is not distinct from $3
       and created_at >= $4`,
    [context.tenant, context.name, context.prompt ?? null, since],
  );
  return Spend.parse(row);
}

const ModelHealth = z.object({
  model: z.string(),
  calls: number,
  failures: number,
});
const Failovers = z.object({
  failed: number,
  answered: number,
  models: z.array(ModelHealth),
});
export type Failovers = Omit<z.output<typeof Failovers>, "models"> & {
  models: (z.output<typeof ModelHealth> & { rate: number })[];
};

/**
 * The fallbacks of the last `hours`, like traceSummary: the calls that failed, how many of them the
 * next model answered, and each model's calls, failures and error rate. A
 * chain writes a trace per model and has no id across them, so "answered"
 * is the next call of the same tenant and name, on another model, that
 * succeeded within a minute: an estimate when calls run side by side.
 */
export async function failovers(hours: number): Promise<Failovers> {
  await io();
  const since = "created_at >= now() - make_interval(hours => $1)";
  const [row] = await query(
    `with t as (
       select ok, model,
         lead(model) over w as next_model,
         lead(ok) over w as next_ok,
         lead(created_at) over w - created_at as gap
       from traces where ${since}
       window w as (partition by tenant, name order by seq)
     )
     select count(*) filter (where not ok) as failed,
       count(*) filter (where not ok and next_ok and next_model <> model
         and gap <= interval '1 minute') as answered
     from t`,
    [hours],
  );
  const models = await query(
    `select model, count(*) as calls, count(*) filter (where not ok) as failures
     from traces where ${since}
     group by model order by count(*) desc, model`,
    [hours],
  );
  const parsed = Failovers.parse({ ...row, models });
  return {
    ...parsed,
    models: parsed.models.map((m) => ({
      ...m,
      rate: m.calls ? m.failures / m.calls : 0,
    })),
  };
}
