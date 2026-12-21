# Routing models by task

Every call to a model names a **task**, and one table in
[`src/lib/routing.ts`](../src/lib/routing.ts) picks the model for it. Model ids and prices
stay in [`src/lib/providers.ts`](../src/lib/providers.ts); application code never names one.

## The layer

- **A route** is a provider and a size, `anthropic/small` or `anthropic/large`. The sizes
  are places in the provider's model list: small is the first (Haiku), large the second
  (Sonnet). The type is `` `${ProviderName}/${Size}` ``, so the compiler checks the table.
- **`modelFor(task)`** returns the task's routes as one model, a chain: each route answers
  when the one before fails with a retryable error (429, 5xx, a lost connection) before it
  returns. A chain of one route is that model. Every call is traced.
- **`modelOf(route)`** and **`aiModel(provider, id)`** give one model, traced, for code that
  must pin a route, such as an eval that measures a size.

The AI SDK hides the request shape, the tool loop and structured output. Caching
(`providerOptions.anthropic.cacheControl` on the chat's system prompt) and reasoning effort
stay provider-specific. The terminal chat keeps the raw SDK (`anthropic()` in
`providers.ts`), so the wire format stays visible.

## The table

| Task        | Used by                                                            | Route             |
| ----------- | ------------------------------------------------------------------ | ----------------- |
| `chat`      | the web chat's answer, the voice line, the golden set's answers    | `anthropic/small` |
| `generate`  | dashboards and pages at `/dashboards` (`/api/generate`)            | `anthropic/small` |
| `research`  | the investigation analyst, `pnpm compare:retrieval`                | `anthropic/small` |
| `summarize` | the chat's summary of older turns                                  | `anthropic/small` |
| `extract`   | memories, document extraction, `pnpm extract`, `pnpm extract:eval` | `anthropic/small` |
| `triage`    | intake (`/api/intake`), the approval workflow's classification     | `anthropic/small` |
| `read`      | the specialists, the browser and scraper, recordings and video     | `anthropic/small` |
| `judge`     | the golden set's judge (`pnpm eval`)                               | `anthropic/small` |

Every task runs on Haiku, by choice: the calls are short and structured, and Haiku costs a
twentieth of Sonnet. A task moves up only where its eval shows a gap (decision D16 in
[`brain/architecture/decisions.md`](../brain/architecture/decisions.md)).

## Measured

`pnpm routes [--task chat|extract|triage] [--size small|large] [--runs n]` runs each task's
eval on a size, pinned with `modelOf`, not through the chain, and reads the cost and the
p95 latency back from the run's traces (`spend` in `lib/tracing.ts`). The calls go under
the `routes` tenant, so `/admin/traces` shows the run's bill. The judge has its own trace
name, so its calls aren't on the bill of the model it judges.

- **chat:** the 12 golden cases, answered with the chat's prompt and tools, scored by the
  judge from 0 to 1.
- **extract:** the 18 labeled documents of `content/eval/documents`, classified then
  extracted. The score is the share of expected fields right, and 0 when the kind is wrong,
  since the wrong kind means the wrong schema.
- **triage:** the 12 messages of `content/eval/intake.json`, 4 per team across the 3
  priorities. Half a point for the team, half for the priority.

Our run, 2026-12-21, `pnpm routes --runs 1`: 90 calls, $0.024 with the judge.

| task    | size  | score        | sd   | $ per case | p95   | calls |
| ------- | ----- | ------------ | ---- | ---------- | ----- | ----- |
| chat    | small | 0.91         | 0.14 | $0.0008    | 2.5 s | 30    |
| chat    | large | not measured |      |            |       |       |
| extract | small | 1.00         | 0.00 | $0.0006    | 3.5 s | 36    |
| extract | large | not measured |      |            |       |       |
| triage  | small | 0.96         | 0.14 | $0.0001    | 1.5 s | 12    |
| triage  | large | not measured |      |            |       |       |

The large rows are not measured: Haiku only is a decision, and `--size large` fills them
for about $0.50 when a task is a candidate to move. One run has noise: with an sd of 0.14
over 12 cases, the standard error is about 0.04, so a gap smaller than about 0.08 between 2
sizes says nothing.

The course's reference run measured both sizes (its numbers, not ours): chat 0.83 small
against 0.87 large, at $0.0008 against $0.0171 a case and a p95 of 3.4 s against 4.8 s;
extraction 0.96 against 0.97, at $0.0006 against $0.0096; triage 0.96 on both, at $0.0001
against $0.0019. Every gap was inside the noise, at a twentieth of the price: the evidence
that the small model holds up.

| Task        | Route             | Why                                                                   |
| ----------- | ----------------- | --------------------------------------------------------------------- |
| `chat`      | `anthropic/small` | measured 0.91; the course's large model scored within the noise       |
| `generate`  | `anthropic/small` | no eval; follows `extract`, a structured output from a schema         |
| `research`  | `anthropic/small` | no eval; follows `chat`, the same tool loop over the knowledge base   |
| `summarize` | `anthropic/small` | no eval; follows `chat`, and a failed summary falls back to the turns |
| `extract`   | `anthropic/small` | measured 1.00 on the 18 documents                                     |
| `triage`    | `anthropic/small` | measured 0.96 on the 12 messages                                      |
| `read`      | `anthropic/small` | no eval; follows `extract`, reading a page or a frame into text       |
| `judge`     | `anthropic/small` | the user's choice; calibrating it against a person is a later ticket  |

**Another provider or a bigger model** would be one more entry in `providers.ts` and one
more route. These evals are how to judge it: run them on it, and move a task only where its
score beats the current route's by more than the noise, at a price worth paying.

**Not routed, on purpose:** the explain pipeline (Claude Agent SDK, on the Claude Code
sign-in), the framework comparison (`pnpm frameworks`, one model on purpose), and the
terminal chat and its research chain, which use the raw `Provider` interface.

## Overriding

`ROUTES` holds comma-separated `task=route` pairs, such as
`ROUTES=chat=anthropic/large,judge=anthropic/large`. Each pair replaces its task's first
route and keeps the rest behind it. The table is checked when `routing.ts` loads, which in
`next dev` is the first request that needs a model: a pair that names an unknown task or
route, or a task twice, throws with the lists of both. Nothing falls back to a default, and
an empty `ROUTES` is no override.

## When a model fails

A provider outage, a rate limit and a refusal are 3 different failures, and the person
sees something different for each:

| Failure                                                | What happens                                                        | What the person sees                                                    |
| ------------------------------------------------------ | ------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| An outage or overload (5xx, 529), or a lost connection | the chain hands the call to the next model before the stream starts | the answer, from the next model; with none left, the sentence and Retry |
| A rate limit (429)                                     | the same                                                            | the same                                                                |
| A refusal                                              | nothing: it is the model's answer                                   | the refusal, as the answer                                              |
| A bad request (400) or a bad key (401)                 | no fallback: it would fail on any model                             | the sentence and Retry; the trace has the provider's message            |
| A failure after text has streamed                      | no fallback: part of a reply is already on the page                 | what streamed, then the sentence and Retry                              |

The AI SDK retries a retryable error twice with backoff before it gives up, and those
retries wrap the whole chain. An overload that arrives inside the stream, before any text,
counts as a failed start: the Anthropic adapter reads the first event before it returns.
The fallback is per call, not per turn.

The sentence is "WorkBot cannot reach its model right now. Try again in a minute."
(`MODEL_UNREACHABLE`, set by the chat route's `onError`). The browser never sees the
provider's error; `/admin/traces` keeps it.

## Rehearsing an outage

`OUTAGE` names a provider (`anthropic`) or a model id. Every call to it then fails with a
503 before it reaches the network, and `/admin/traces` shows the failed call with "Simulated
outage of <model>" as its reason. An unknown value throws at load with the list of what it
accepts. Locally only, never in production:

```sh
OUTAGE=claude-haiku-5-5 pnpm dev   # every task is on Haiku, so the chat shows the sentence
OUTAGE=anthropic pnpm dev          # the same, for every Anthropic model
```

With a second route behind Haiku, the first command would show the next model answering.
