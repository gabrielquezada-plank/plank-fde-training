# Decisions

Each decision has a number, what was decided, why, what it costs, what reversing it would
take, and the date. Cite one by its number, such as "D3". A reversed decision stays here,
marked **Superseded by D<n>**, and is never deleted.

## D1

**One Postgres with pgvector, and PGlite for tests.** Every table and the knowledge base's
vectors live in one database; tests and local runs use PGlite, the same SQL in-process.

- **Why:** the data is small and joins on request ids. One store means one backup and one
  failure to plan for, and tests need no server.
- **Cost:** rows and vectors scale together; PGlite and Neon must accept the same SQL.
- **To reverse:** move `chunks` to a vector store behind `src/lib/knowledge.ts`'s search.
- **Date:** 2026-12-08. [`src/lib/db.ts`](../../src/lib/db.ts), [`src/lib/schema.ts`](../../src/lib/schema.ts)

## D2

**A read-only database MCP server.** Agents query the database through `mcp/database.ts`,
and Postgres itself keeps every query read-only: the session default and an explicit
read-only transaction per call.

- **Why:** an agent can inspect real data while it works, and can't change it.
- **Cost:** one more local server, which needs `DATABASE_URL` in `.env.local`.
- **To reverse:** remove it from `.mcp.json` and the 2 other configs ([D13](#d13)).
- **Date:** 2026-12-08. [`mcp/database.ts`](../../mcp/database.ts)

## D3

**Anthropic only, behind a `Provider` interface, with `claude-cli` for local live tests.**
The OpenAI provider was built and dropped the same day.

- **Why:** one provider to price, test and secure. The interface keeps a second one possible,
  and `claude-cli` runs live tests on the Claude Code subscription instead of API money.
- **Cost:** no fallback when Anthropic is down ([`docs/architecture.md`](../../docs/architecture.md)).
- **To reverse:** add a provider to `src/lib/providers.ts`, its price, and its key in `src/lib/env.ts`.
- **Date:** 2026-12-09. [`src/lib/providers.ts`](../../src/lib/providers.ts), [`src/lib/claude-cli.ts`](../../src/lib/claude-cli.ts)

## D4

**Rate limits counted in Postgres, per visitor cookie or IP.**

- **Why:** serverless functions share no memory, so a counter in memory would reset on
  every cold start.
- **Cost:** a query before each paid request; a new cookie gets a new budget.
- **To reverse:** move the buckets to a cache such as Redis behind `hit()`.
- **Date:** 2026-12-10; the 5-minute chat window was added 2026-12-16.
  [`src/lib/rate-limit.ts`](../../src/lib/rate-limit.ts)

## D5

**Every agent run has limits on steps, dollars and seconds.**

- **Why:** a loop that never ends spends money with nobody watching.
- **Cost:** a hard task can stop short and say so.
- **To reverse:** raise the limits per agent; never remove them.
- **Date:** 2026-12-11. [`src/lib/agent.ts`](../../src/lib/agent.ts)

## D6

**The knowledge base is Markdown files, chunked by `##` heading, searched by words or
vectors, and read by agents through `find`, `ls`, `cat` and `grep`.**

- **Why:** on 10 questions, pasting the top 5 chunks failed on questions spanning documents,
  while the agent's tools answered them ([`docs/retrieval-comparison.md`](../../docs/retrieval-comparison.md)).
  Vectors are optional, so search works without a Voyage key.
- **Cost:** the agent spent 15.8 times the tokens of top-5.
- **To reverse:** answer with top-5 first and hand only uncited questions to the agent (the
  hybrid in the comparison, not built).
- **Date:** 2026-12-14. [`src/lib/knowledge.ts`](../../src/lib/knowledge.ts), [`src/lib/knowledge-tools.ts`](../../src/lib/knowledge-tools.ts)

## D7

**Specialists as tools behind an analyst.** The analyst calls a knowledge specialist and a
web specialist, each its own agent loop with its own budget, and gets back findings only.

- **Why:** each specialist's context and budget stay its own, so a runaway web search can't
  spend the analyst's budget.
- **Cost:** more model calls and a log to read.
- **To reverse:** give the analyst the specialists' tools directly.
- **Date:** 2026-12-14. [`src/lib/investigate.ts`](../../src/lib/investigate.ts)
- **Status:** reversed on 2026-12-22. On the golden set's 17 knowledge cases, one agent with
  the specialists' tools scored the same (0.94 against 0.89, under the 0.07 of noise) for half
  the dollars and half the seconds, so the investigation is one agent now
  ([`docs/architecture.md`](../../docs/architecture.md), One agent against several). The Day
  26 decision record supersedes this one.

## D8

**Fetching and browsing stay in bounds.** Every fetch and redirect refuses private
addresses, pages are capped at 512 KB, and the browser agent has a step limit.

- **Why:** URLs come from models and users, and a server that fetches them can be pointed
  at internal systems.
- **Cost:** some public pages behind odd redirects can't be read.
- **To reverse:** don't. Loosen one limit at a time, with a test.
- **Date:** 2026-12-14. [`src/lib/tools/web.ts`](../../src/lib/tools/web.ts), [`src/lib/browse.ts`](../../src/lib/browse.ts)

## D9

**Inngest for durable workflows, in dev mode whenever the signing key is missing.**

- **Why:** a document can wait 3 days for a reviewer, longer than any request lives, and a
  step must resume after a crash or a deploy. Without a key, local runs go to the dev server
  and never to Inngest Cloud.
- **Cost:** a second service that must be up; uploads fail while it's down.
- **To reverse:** a queue table in Postgres and a scheduler, with our own retries.
- **Date:** 2026-12-16. [`src/inngest/client.ts`](../../src/inngest/client.ts)

## D10

**Traces hold no content:** only tenant, name, model, tokens, dollars, milliseconds and errors.

- **Why:** cost and failures per tenant without storing what anyone said.
- **Cost:** a bad answer can't be read back from its trace.
- **To reverse:** add a text column with a retention rule, and say so in the privacy policy.
- **Date:** 2026-12-16. [`src/lib/tracing.ts`](../../src/lib/tracing.ts)

## D11

**Prompt versions live in the database, split by a hash of the tenant.** Each version has a
share of traffic out of 100.

- **Why:** a prompt changes or rolls back without a deploy, and a tenant keeps one version.
- **Cost:** a query per chat, and the code's prompt is only the seed.
- **To reverse:** read the prompt from code again in the chat route.
- **Date:** 2026-12-16. [`src/lib/prompts.ts`](../../src/lib/prompts.ts)

## D12

**A golden set with a judge decides whether a prompt version is worse.** 12 cases, each with
written criteria, answered with tools and scored by a model.

- **Why:** a version is measured before it gets traffic, not after.
- **Cost:** each run spends API money, about $0.04 for 2 versions.
- **To reverse:** compare versions on live traffic only.
- **Date:** 2026-12-16. [`src/lib/eval.ts`](../../src/lib/eval.ts), [`content/eval/golden.json`](../../content/eval/golden.json)

## D13

**One policy for Claude Code, Codex and OpenCode.** `AGENTS.md`, `.claude/settings.json`,
`.mcp.json` and `.claude/skills/` are the source; each CLI gets a small file that points to it.

- **Why:** an agent behaves the same whichever CLI runs it, and none can read `.env.local`.
- **Cost:** 3 config files to keep in step, which a test checks.
- **To reverse:** delete `.codex/`, `opencode.jsonc`, `.opencode/` and `.agents/`.
- **Date:** 2026-12-17. [`scripts/agent-config.test.ts`](../../scripts/agent-config.test.ts)

## D14

**The fleet merges through its own queue into `day-22`, not GitHub's merge queue.**
`scripts/fleet.mjs` reviews each fleet pull request with 4 reviewers, squash-merges the
approved ones into `day-22`, and checks the branch after each batch; `day-22` reaches `main`
through one pull request a person merges.

- **Why:** GitHub's merge queue needs a repository an organization owns, and this one is
  personal. A separate branch keeps 50 automatic merges away from `main`.
- **Cost:** the queue is code we keep, and GitHub doesn't close issues on merges into a
  branch that isn't the default, so the queue closes them itself.
- **To reverse:** move the repository to an organization and turn on its merge queue, with
  the 4 reviewers as required checks.
- **Date:** 2026-12-18. [`scripts/fleet.mjs`](../../scripts/fleet.mjs),
  [`docs/fleet.md`](../../docs/fleet.md)

## D15

**No agent framework becomes the default; each keeps the place it earns.**

- The chat keeps the AI SDK, and the analyst keeps our own tool loop.
- The Claude Agent SDK stays on the explainer pipeline.
- LangGraph.js is the framework for the first agent that must pause midway for a person and resume.
- The OpenAI Agents SDK is a pattern to copy, not a dependency.

- **Why:** two reasons.
  - On the same agent, tools, model and 5 topics, all 15 runs wrote sourced reports for $0.0021 to $0.0040 and 10.8 to 16.6 s each. Topics moved the numbers as much as frameworks did, so the numbers don't decide.
  - Fit with our stack does. LangGraph's checkpoints live in our Postgres, and its graph tests offline. The Claude Agent SDK is already in use. The OpenAI Agents SDK reaches Claude only through a beta adapter, and its tracing needs an OpenAI key.
- **Cost:**
  - LangGraph adds 4 packages and the most code we own: state, reducers and a tools node.
  - The OpenAI Agents SDK stays installed only for the comparison, as an approved exception to Anthropic-only.
- **To reverse:**
  - Move an agent onto a framework by wrapping the shared tools in `src/lib/frameworks/tools.ts`, as the 3 runners do.
  - Drop the comparison by deleting `src/lib/frameworks/` and `cli/frameworks.ts` and their packages.
- **Date:** 2026-12-18. [`docs/frameworks.md`](../../docs/frameworks.md),
  [`src/lib/frameworks/`](../../src/lib/frameworks/)

## D16

**One routing table picks the model per task, and every task starts on the small model.**

- Every model call names a task; `routes` in `src/lib/routing.ts` maps each task to a chain
  of routes, and `ROUTES` overrides it without a deploy.
- Every task routes to Haiku alone. A task moves up only when its eval, run on both sizes,
  shows a gap larger than the score's standard error (sd / √n), and with the user's go.

- **Why:** two reasons.
  - Our measurement on Haiku: chat 0.91, extraction 1.00, triage 0.96, at $0.0001 to
    $0.0008 a case (`pnpm routes --runs 1`, 2026-12-21). The course's run on both sizes
    found every gap inside the noise, at a twentieth of the price.
  - One table keeps model choice out of application code: a change of model is one line,
    and every call is traced under its task.
- **Cost:**
  - No second model behind Haiku, so a Haiku outage reaches the person as one sentence and
    a Retry button.
  - The large rows aren't measured; filling them costs about $0.50.
- **To reverse:** set a task's routes in the table, or `ROUTES=task=anthropic/large`, after
  `pnpm routes --task <task> --size large` shows the gap.
- **Date:** 2026-12-21. [`docs/routing.md`](../../docs/routing.md),
  [`src/lib/routing.ts`](../../src/lib/routing.ts)

## D17

**Evals are the development loop, and their judge stays on Haiku, measured against a person.**

- Every task has 30 or more cases; checks in code score first, and the Haiku judge scores
  the rest against written criteria. Every summary ends with the detectable change.
- The judge's route stays `anthropic/small`, the same model as the chat it grades.

- **Why:** two reasons.
  - Haiku keeps every paid call on Haiku, the user's rule, at about $0.0002 a judged answer.
  - The calibration found no lean: on 20 replies a person scored, the judge agreed within
    0.25 on all 20, with an average offset of −0.02 (`pnpm eval:calibrate`, 2026-12-21).
- **Cost:**
  - The self-grading risk stays: a model can favor answers like its own, which the course
    measured at 0.08 with a judge one size up. Our calibration tested only 5 partial or zero
    scores, so it can't rule out a lean on the hard cases.
  - A person scores about 10 replies a week, the lowest-scoring of a full run first.
- **To reverse:** `ROUTES=judge=anthropic/large`, or one line in `routes`, then calibrate
  again on the same labels to compare.
- **Date:** 2026-12-21. [`docs/routing.md`](../../docs/routing.md),
  [`cli/eval-calibrate.ts`](../../cli/eval-calibrate.ts)
