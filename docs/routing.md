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
twentieth of Sonnet. A task moves up only where its eval shows a gap.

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
