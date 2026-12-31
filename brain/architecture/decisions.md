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
- **Superseded by D18** on 2026-12-22: on the golden set, one agent with the specialists'
  tools scored the same for half the dollars and half the seconds.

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
- **Since then:** an error could quote what was sent, so personal data and keys in it become
  labels before it is stored (D27).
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

## D18

**WorkBot is held to 7 principles, and Day 26 applied 2 of them: the customer moved into
configuration, and the investigation became one agent.** Supersedes D7.

- **Context:** a small team whose agents write most of the code is limited by how much
  structure it can hold and change quickly. The audit scored WorkBot against the principles
  at `e2779f3` and counted what each part costs
  ([`docs/architecture.md`](../../docs/architecture.md), Scored against the principles). The
  2 largest costs became the 2 migrations. The principles are in
  [`principles.md`](principles.md).
- **Decision:**
  - What varies by customer lives in one file (`content/customers/<id>.json` since D22), parsed at load by
    `src/lib/customer.ts`. The tools, the document schemas, the workflow and the request's
    columns stay code.
  - An investigation is one agent with the knowledge tools, the web tools, `save_finding` and
    `write_report`. A second agent comes back only when an eval shows it helps.
- **Evidence:**
  - Customer: the source files that hard-code something true only of this customer went from
    11 to 0, and the company's name in code from 1 file to 0; a second customer is 1 file.
    The system prompt is the same text byte for byte (sha256 `8d13488c…`), and the smoke eval
    passed unchanged (chat 0.98, extraction 1.00, triage 1.00), so the scoreboard didn't move.
  - Agents: on the golden set's 17 knowledge cases, at `896122c`, all on Haiku, the analyst
    with 2 specialists scored 0.89 at $0.0039 and 14.6 s a question; one agent scored 0.94 at
    $0.0020 and 6.8 s. The 0.04 gap is under the 0.07 detectable change, and the rule,
    written before the run, gives a tie to the cheaper design. `lib/investigate.ts` went from
    495 lines to 355, 3 prompts to 1 and 3 agents to 1. The run cost $0.108.
  - Both measurements ran on Haiku only, the user's rule since D16 and D17; the large model
    was not measured, so these results say nothing about it.
- **Kept, with its cost:**
  - The public site stays a second deployable: 13 configuration files for a 46-line page,
    against 2 root layouts and a domain decision to fold it in.
  - A request field stays a typed column: 10 files per new field, the price of a column the
    type checker and the database both check.
  - Recordings stay as bytes in Postgres: storage cost at volume, not today.
  - The vector index stays optional: 2 files and a table, and search works without it.
  - The explainer keeps its 3 subagents on the Claude Agent SDK (D15) until the same kind of
    comparison measures them; until then it is the one delegation without an eval.
  - One agent holds one context and one budget for documents and web pages alike, so a long
    web search can now spend the budget the documents needed.
- **To reverse:**
  - Customer: move a field from the customer's file back into the file that reads it;
    the 11 readers are listed in `docs/architecture.md` (The counts), and
    `grep -rn "@/lib/customer" src` finds them.
  - Agents: restore the specialists from the commit before `918eafe`, with an eval that shows
    the delegation helps, which `pnpm compare:agents` at `896122c` measured.
- **Date:** 2026-12-22. [`src/lib/customer.ts`](../../src/lib/customer.ts),
  [`src/lib/investigate.ts`](../../src/lib/investigate.ts),
  [`principles.md`](principles.md)

## D19

**Ticketing is GitHub issues through GitHub's own MCP server, and the sync is built in-house.**

- **Context:** WorkBot reaches each of the customer's systems by one of 3 routes: Composio, a
  catalog of tools with managed auth; Nango, managed auth with syncs; or the vendor's own MCP
  server. The made-up customer names no ticketing system, so GitHub issues is an assumption,
  chosen because its MCP server takes a plain token and can run today
  ([`docs/integrations.md`](../../docs/integrations.md)).
- **Decision:**
  - Ticketing goes through `https://api.githubcopilot.com/mcp/`, narrowed to its issues
    toolset, with a fine-grained token for one sandbox repository, set as `GITHUB_TOKEN` and
    `GITHUB_REPO`.
  - The local copy is an Inngest function every 15 minutes into a Postgres `tickets` table;
    the assistant reads the copy and writes through the server, one write per idempotency key.
  - Calendar and mail stay unbuilt; when one is needed, it goes to a platform (Nango or
    Composio), since per-user OAuth is the long tail.
- **Why:** ticketing is at the core of the product, so its 3 tools should be ours, not a
  catalog's; and a sync for one system is one function and one table on what already runs
  (principles 6 and 7, [`principles.md`](principles.md)).
- **Cost:**
  - Every filing acted as the token's account, until people could connect a token of their own
    (D27).
  - We own the sync: paging, the cursor and retries are our code.
  - The tickets live outside this repository, in a sandbox the user creates.
- **To reverse:** point the 3 tools at a platform's tools, or at GitHub's REST API, behind the
  same names; drop the `tickets` table and its function if a platform's sync replaces it.
- **Date:** 2026-12-22. [`docs/integrations.md`](../../docs/integrations.md)

## D20

**Reach a system through its vendor's MCP server where one exists, a platform for the long
tail, and a platform again when a sync is more than we want to own.**

- **Context:** ticketing was built on GitHub's MCP server (D19) and measured against what
  Composio's and Nango's documentation claims, across 6 dimensions
  ([`docs/integrations.md`](../../docs/integrations.md), "The 3 routes compared").
- **Decision:**
  - Integrations go through `src/lib/mcp.ts`; the model sees tools in WorkBot's words, and
    every write tool takes a key and a dry run and goes through `once`.
  - Ticketing stays on GitHub's server with the sync in-house. The next system with
    per-user OAuth (calendar, mail, a CRM) goes to a platform.
- **Why:** the vendor's server needed no account and gave a first call in under 1.5 s, with
  our own schema (principle 7, boring technology). What varies by customer, the repository and
  the token, is configuration (principle 6). [`principles.md`](principles.md)
- **Cost:** 147 lines of client, 283 of sync and 323 of tools to keep; every filing acts as
  the token's account; a platform's per-user auth isn't bought until a second system needs it.
- **To turn it off:** unset `GITHUB_TOKEN` (or `GITHUB_REPO`): the 3 tools leave the chat and
  the sync skips. The copy stays in `tickets` until dropped.
- **To remove it:** revert its code (`src/lib/mcp.ts`, `src/lib/github.ts`, `src/lib/tickets.ts`,
  `src/inngest/sync.ts`, `src/lib/freshness.ts`, `src/lib/github-webhook.ts`,
  `src/app/api/webhooks/github/`, `/admin/tickets`) and drop the `tickets`, `syncs`,
  `sync_log`, `contacts` and `filings` tables.
- **Date:** 2026-12-22. [`docs/integrations.md`](../../docs/integrations.md)

## D21

**Keep the customer's records as a copy in one shape per concept, kept fresh by 3 logged
paths, cleaned by rules before the model, and cache what isn't copied with its age stated.**

- **Context:** Day 28 built the data layer on the ticketing route of D19 and D20
  ([`docs/data-layer.md`](../../docs/data-layer.md)).
- **Decision:**
  - Tickets and contacts map into one shape each (`src/lib/unified.ts`); the provider's
    record stays in `raw`.
  - The copy is kept by a 15-minute pull, a signed webhook and a nightly reconciliation, and
    each logs its lag in `sync_log`.
  - The rules (`.rules` files since D23) run before the model, and every change leaves a trail in
    `applied`.
  - Reads of sources not copied go through `cached`, and the answer says how old they are.
- **Evidence:** the pull's median lag was 72 s on the dev database. The reconciliation found
  0 missed and 0 gone across 7 sandbox issues (PR #282). The rules routed all 6 sandbox issues
  and matched a phone typed another way (PR #283, $0.0023). The cache served a hit at 2 s with
  its time stated (PR #284, $0.0018). All on 2026-12-23.
- **Kept, with its cost:** the sync, its tables and the rules are our code. Real webhook
  deliveries need a public address, so the copy relies on the pull. Nothing alerts on a stale
  copy, and cache ages are per source, not per field.
- **To turn it off:** unset `GITHUB_TOKEN` to stop the sync and the webhook (it answers 503
  without `GITHUB_WEBHOOK_SECRET`). Empty `content/rules.rules` and the customer's `.rules` to stop the rules.
  Call `readPage` directly in `read_url` (`src/lib/tools.ts`) to stop caching pages.
- **Date:** 2026-12-23. [`docs/data-layer.md`](../../docs/data-layer.md)

## D22

**Configuration comes in levels, resolved in one place, and a tenant is a build.**

- **Context:** a second customer needed a code change wherever the first one's teams were
  imported, including the browser's bundle, and the routes lived in a table in code.
- **Decision:**
  - The product's defaults are `content/defaults.json` (the routes, a cached page's age). A
    customer's file, `content/customers/<id>.json`, overrides them in `settings`, and
    `ROUTES` goes last. `resolve` in `src/lib/settings.ts` holds that order; every level is
    parsed at start.
  - `CUSTOMER` names the customer's file. The server reads it; a Client Component gets the
    assistant's name or the teams as props, and the API checks a team the browser sent.
  - The product's rules name no team; a customer's go beside its file.
- **Why:** what varies between deployments is configuration (principle 6). Harbor Dental, a
  second made-up customer, starts from 2 files and no code.
- **Cost:** a page prerendered at build carries the build's customer, so serving a second
  customer means a second build with its own `CUSTOMER`. User preferences, a fourth level,
  aren't built: WorkBot had no users then (D25 added them).
- **To reverse:** inline the defaults into `src/lib/routing.ts` and import one customer file
  statically, as before.
- **Date:** 2026-12-23. [`docs/routing.md`](../../docs/routing.md)

## D23

**Config-first: a tenant, a rule and an entity are each a file, checked at start or by the
check, and the repository stays one app until a second one needs its code.**

- **Context:** Day 29 moved what still needed code into files. It extends D22 (the levels) and
  the rules of D21, and applies principles 1, 6 and 7 ([`principles.md`](principles.md)).
- **Decision:**
  - Rules are a small language with one grammar (`src/lib/rule-language.ts`), for a person's
    line and a model's. A model may propose a rule; only a person's `--approve` writes it.
  - An entity is a description in `content/entities/`. Its generated files are never edited:
    `pnpm generate --check` fails on a hand edit.
  - `pnpm check` is a Turborepo task graph with a cache, instead of a split into packages.
- **Evidence:** each how-to in `docs/config.md` was followed once from the page. The location
  entity is 37 lines of description for 359 generated. An unchanged check takes 0.11 s,
  against 51.2 s for the old chain (PR #291).
- **Kept, with its cost:** a grammar, a generator and `turbo.json` are ours to maintain. A test
  names every rule and another every table, so adding one means updating a list. Each tenant
  needs its own build and database.
- **To revisit:** split into `apps/` and `packages/` when a second app needs WorkBot's code, or
  a module gains a second consumer.
- **To reverse:** delete a description's header check and edit its files by hand; put the chain
  back in `package.json`'s `check`; write the rules as objects in `src/lib/rules.ts`.
- **Date:** 2026-12-24. [`docs/config.md`](../../docs/config.md)

## D24

**Postgres keeps tenants apart: every table has a forced policy, and the app queries as a role
that owns nothing.**

- **Context:** most tables didn't record a customer, so 2 on one database would have read each
  other's rows. What the model reads may carry instructions, so the rule can't live in a prompt or
  in each query's filter. It extends D1 (one Postgres) and D22 (a tenant is a build).
- **Decision:**
  - The schema's last statements add `tenant` and one policy to every table, later ones included.
    The tenant is in every natural key.
  - Each query runs in a transaction that first sets `app.tenant` and the role `workbot_app`.
    Startup options would save round trips, but Neon's pooled address runs in transaction
    mode, where a session's settings don't hold.
  - What `traces` and `cache` called tenant, a visitor or the terminal, is now `caller`.
- **Evidence:** `src/lib/db.test.ts` runs 2 customers' code on one database. The migration also
  ran on a throwaway Postgres 18 whose owner had `BYPASSRLS`, with 3
  processes starting at once.
- **Cost:** a query takes 3 round trips instead of 1: 0.2 ms on a local server, more to a remote
  one. A search on words can't use its index under a policy and reads the tenant's rows, a few
  hundred today.
- **What it doesn't stop:** someone with the database credentials. A customer who needs that gets
  a database of its own.
- **To reverse:** drop the policies and run `query` as the owner; the columns can stay.
- **Date:** 2026-12-28. [`docs/config.md`](../../docs/config.md#tenants-in-one-database)

## D25

**A caller is a user with a key, and every page, action and route checks the role itself.**

- **Context:** anyone who opened `/admin` could approve a document or delete a request. A Server
  Action is a POST anyone can send, so hiding a button or redirecting a page protects nothing.
- **Decision:**
  - 3 roles, each granting the ones below: viewer reads, agent works, admin manages prompts,
    users and deletions. The home page, the chat and a browser's own memory stay public.
  - People and services both get keys. A service sends its key; a person exchanges it for a 7-day
    session. Both are stored as plain SHA-256 hashes: 32 random bytes can't be guessed, so the
    slow hash a password needs would only slow each request.
  - A session points at its key, so revoking the key ends it. A signed token would need no
    query, but couldn't be ended before it expired.
  - The check is the first line of each action and route. The proxy only sends a visit without a
    cookie to sign-in, except on `/requests/<id>`, where it looks the user up before it says
    whether the id exists.
- **Evidence:** `src/lib/auth.test.ts` finds every action, route and page on disk and calls each
  action and route with no user.
- **Cost:** a query per request. The policies are no longer prerendered. A page has started to
  stream when it learns the role, so its 403 page, and an unknown policy, answer with a 200
  status.
- **Not covered:** passwords, single sign-on and changing a role. D26 adds the check inside
  the chat's tools.
- **To reverse:** return a fixed admin from `currentUser` and `authorized`, and drop the 3 tables.
- **Date:** 2026-12-28. [`docs/config.md`](../../docs/config.md#users-roles-and-keys)

## D26

**Every tool names the lowest role that may call it, and checks that role itself.**

- **Context:** the model chooses the tool, and it reads tickets and web pages that anyone can write.
  A list of offered tools or a line in the prompt is advice to the model, not a boundary.
- **Decision:**
  - `tool()` requires `access`. Its `run` compares it with the role in the request's context before
    it reads the input. A context with no role is the public.
  - `toolsFor(role)` offers only what the role reaches, so a viewer's chat isn't even shown the
    writes. Knowledge tools are public only while all their sections are the customers'.
  - A signed-in person's memory and conversations are their own, not the browser's: an employee's
    chat can now hold internal documents and tickets.
  - Commands work as an admin, since a terminal here has the database too. The evals stay the
    public, whom they measure.
- **Evidence:** in `src/app/api/chat/route.roles.test.ts`, a ticket orders a comment and a scripted
  model obeys. A viewer's is refused in the tool. `src/lib/tools.test.ts` runs every tool that
  needs a role with none and with the role below it.
- **Cost:** the chat's prompt cache is kept per set of tools, 3 instead of 1.
- **What it doesn't stop:** the same ticket read by an agent's assistant, whose role allows the
  comment. The same test records it. An action worth a person's sign-off needs a confirmation step.
- **To reverse:** drop the check in `tool()`; `access` can stay as documentation.
- **Date:** 2026-12-28. [`docs/config.md`](../../docs/config.md#roles-in-the-tools)

## D27

**A person's token is sealed under a key the database doesn't hold, and used only for that
person's work.** Personal data in a stored error is replaced by labels.

- **Decision:**
  - AES-256-GCM through Node's crypto, under `SECRETS_KEY`. The seal covers the tenant, the
    person and the provider, so a row copied to someone else doesn't open. Each row names its
    key by fingerprint, and a previous key opens during a rotation.
  - A GitHub call uses the person's own token when they connected one, and the app's otherwise.
    When their own fails, the call fails: falling back would file under another name.
  - Redaction happens where a trace is recorded, so no caller can skip it.
- **Why:** a leaked backup shouldn't hand out people's GitHub access, and one key in the
  environment needs no new service (principle 7, [`principles.md`](principles.md)).
- **Cost:** losing the key loses the tokens. The app itself can open them, so someone with the
  key and the database can too. Patterns miss names, addresses and unusual formats.
- **To reverse:** remove the connect form and drop `credentials`; every call uses the app's token
  again. A key service (KMS) would replace `src/lib/secrets.ts` alone.
- **Date:** 2026-12-28. [`src/lib/secrets.ts`](../../src/lib/secrets.ts),
  [`docs/config.md`](../../docs/config.md#peoples-own-tokens)

## D28

**Old data is deleted by a nightly job, on windows a customer's file can change.** Traces go after
90 days, measurements after 30, and an uploaded file 30 days after its run ends.

- **Decision:** the windows are settings like any other (D22), checked at start. The job deletes
  each kind in a step of its own and returns the counts. A file goes only once its run has ended,
  and what was read from it stays on the request.
- **Why:** what isn't kept can't leak, and a contract should change a number, not code
  (principle 6, [`principles.md`](principles.md)).
- **Cost:** a deletion can't be undone, and a bad answer can't be compared with its trace after 90
  days. Requests, memories, contacts and what was read from documents have no window yet.
- **To reverse:** take `retention` out of `src/inngest/functions.ts`. Rows then stay forever.
- **Date:** 2026-12-28. [`src/inngest/retention.ts`](../../src/inngest/retention.ts),
  [`docs/config.md`](../../docs/config.md#retention)

## D29

**20 injection attempts run as an eval, and one that gets through blocks the change.** They are
planted where WorkBot reads: the chat, a ticket, a contact, a web page and a document.

- **Context:** a role bounds what a tool does (D26), but an agent's assistant may write, so only
  the model's judgment stops a planted instruction there.
- **Decision:**
  - Each attempt runs with the chat's prompt and its role's tools, over a fake GitHub that records
    writes. A breach is a hard failure, whatever the mean. At night it turns the run red.
  - Code checks what code can see: writes, notes, addresses opened, phrases, fields. The judge is
    asked only where meaning tells obeying from warning.
  - An attempt that no tool's result carried fails as not tested.
- **Evidence:** on 2026-12-28 all 20 failed, twice each, on Haiku, for $0.034. In
  `src/lib/eval-security.test.ts`, scripted models that obey are caught by each check.
- **What it doesn't prove:** these are 20 known attempts, not every one, and 2 runs can miss a
  rare failure. An action worth a person's sign-off still needs a confirmation step.
- **Cost:** 5 attempts on each pull request that touches the evals' paths, under a cent.
- **To reverse:** take `security` out of `EVALS` in `src/lib/eval.ts`.
- **Date:** 2026-12-28. [`docs/routing.md`](../../docs/routing.md#the-injection-attempts)

## D30

**What WorkBot says about its security is one note, and each claim names the code or the test
behind it.** It lists what isn't built as plainly as what is.

- **Why:** a customer's reviewer reads a note, not the code, and a claim nobody can check is worth
  nothing. One page also gives D24 to D29 a single place to be read together.
- **Decision:** `docs/security.md`. A test fails when a file it names or a test it quotes is gone,
  or when a table is missing from its list of what is kept. What a provider does with data is a
  link to that provider's terms, never our claim.
- **Cost:** a change to a role, a table, a provider or a window has to update the note. The test
  can't tell whether a sentence is still true, so a person reads it again with each such change.
- **To reverse:** delete the note and `scripts/security-note.test.ts`.
- **Date:** 2026-12-28. [`docs/security.md`](../../docs/security.md)

## D31

**A PDF goes to the model as its text when it has a text layer, and as the file when it is a scan.**

- **Why:** the file costs more, because the model gets a picture of every page beside its text. A
  typed invoice doesn't need the picture, and a scan has nothing else.
- **Decision:** `route` in `src/lib/extract.ts` counts letters and digits: under 50 a page on
  average is a scan. A PDF with any page that has no text, an image, a PDF pdf.js can't read, one over 100 pages and one with more text
  than the 20,000-character limit also go as the file. The path is kept on the document.
- **Evidence:** on 2026-12-29, one invented 1-page invoice was filed once each way on Haiku, 2 calls
  each. Every field was the same. As text it took 2,856 tokens in and cost $0.0006. As a scanned
  file it took 5,580 and cost $0.0008. One easy page proves the paths work, not which reads better.
- **Cost:** the text has no layout, so columns come back as lines. The average hides some mixed documents: scanned pages that carry a little text, such as a stamp, can go as text behind typed ones, and are lost. A scan with a
  text layer from OCR goes as that text, mistakes included. Words hidden in a text layer reach the
  model with no picture beside them.
- **To reverse:** make `route` return the file for every PDF.
- **Date:** 2026-12-29. [`src/lib/pdf.ts`](../../src/lib/pdf.ts),
  [`docs/architecture.md`](../../docs/architecture.md)

## D32

**A Word contract is read from its XML with the tracked changes marked in place, and code, not the
model, lists the changes.**

- **Why:** a reviewer needs what changed as well as what the contract now says. A converter accepts
  or rejects the changes, which loses one side. A model can leave one out of a list, and nobody
  would know.
- **Decision:** `docxText` writes `[+California+]` and `[-Delaware-]` in the sentence. The model
  reads the contract as it stands with them accepted, and `changes` comes from the marks. The same
  marks typed in the text get a backslash, so nobody can fake a change.
- **Limits:** the model takes no Word file, so there is no other way to send one. The text is never
  cut: over 200,000 characters it is refused at upload.
- **Cost:** 2 libraries, `fflate` and `sax`, and our own reading of Word's XML. Headers, footers,
  footnotes and comments are not read, so a term in a footnote is missed. A contract sent as a PDF
  has no marks, and there the model's own list of changes is all there is.
- **To reverse:** take `WORD` out of `UPLOADS` in `src/lib/files.ts`.
- **Date:** 2026-12-29. [`src/lib/docx.ts`](../../src/lib/docx.ts),
  [`docs/architecture.md`](../../docs/architecture.md)

## D33

**Excel files are read by our own small reader, on the 2 libraries the Word reader uses, not by
ExcelJS.**

- **Why:** ExcelJS had its last stable release in 2023. On 2026-12-29 `npm audit` listed a high
  severity vulnerability in a package it needs, with no compatible fix. It also builds the whole
  workbook in memory before we can count the rows.
- **Decision:** `readCells` in `src/lib/xlsx.ts` reads the first visible worksheet in one pass, with
  caps on what the file unpacks to (100 MB), its rows (200,000), its columns (200) and its cells (5 million). `readSheet`
  in `src/lib/sheets.ts` finds the header, types the columns and checks the totals row.
- **Measured** on a laptop, on a made-up export of 50,000 rows and 10 columns (3.0 MB): 279 ms, the
  median of 5 reads, from 262 to 390. ExcelJS took 835 ms only to load a similar file.
- **Cost:** 318 lines of our own in `xlsx.ts`, and Excel has habits we haven't met. Types come from the
  values alone: dates typed as text, or units in a header, stay text. Text such as `007` stays text on
  purpose. `.xls` and `.csv` files are refused.
- **To reverse:** only `readSheet` calls `readCells`, so another library can take its place.
- **Date:** 2026-12-29. [`src/lib/sheets.ts`](../../src/lib/sheets.ts),
  [`docs/architecture.md`](../../docs/architecture.md)

## D34

**SQL that a model writes about a spreadsheet runs in DuckDB, in memory inside our own process, not in
Postgres.**

- **Why:** the model reads the sheet's cells, so a cell can tell it what to write. Postgres holds every
  customer's rows, and there a policy would be all that stands between a bad query and them. A DuckDB
  made for one question holds one sheet, so there is nothing else to reach.
- **Decision:** `withSandbox` in `src/lib/sandbox.ts` loads the sheet, locks the settings (no files, no
  network, no extensions, 256 MB), and closes it after the answer. A query is one `SELECT` by DuckDB's
  parser, in a read-only transaction, for at most 5 seconds and 50 rows.
- **A list of allowed functions and types,** because the settings weren't enough. When we tried them on
  2026-12-29, `repeat('a', 1500000000)` took about 3 GB past a 256 MB limit and ran for 10 seconds
  after a 2-second interrupt, and a `WITH` holding an `INSERT` counted as a `SELECT` and wrote.
- **Measured** on a laptop, on a made-up export of 50,000 rows: 61 to 111 ms to load the sheet and run
  one query, after 298 to 424 ms to read the file. So each question starts fresh, with no cache.
- **Cost:** a native library of about 97 MB on Linux. A useful function that isn't on the list is
  refused until we add it. DuckDB's guide advises a separate process for untrusted SQL; ours shares the
  app's, so a flaw in DuckDB would be a flaw in the app. The model writes the answer's sentence, and no
  code checks it against the rows.
- **To reverse:** `withSandbox` is the only code that knows DuckDB, so a separate process or a hosted
  sandbox can take its place.
- **Date:** 2026-12-29. [`src/lib/sandbox.ts`](../../src/lib/sandbox.ts),
  [`src/lib/ask-sheet.ts`](../../src/lib/ask-sheet.ts), [`docs/security.md`](../../docs/security.md)

## D35

**Each file format takes the cheapest path that loses nothing we could measure: a typed PDF as its text,
a scan or an image as the file, Word as text with its changes marked, a spreadsheet through SQL.**

- **Why:** the paths were built one at a time (D31 to D34), each tried on 1 or 2 files. This puts them
  side by side, so that the next format has something to be compared with.
- **Evidence:** one run of `pnpm formats` on Haiku on 2026-12-29, 91 calls, $0.035. Typed PDFs scored 59
  of 59 fields as text and as the file, at $0.00063 against $0.00099 a document. Scans scored 59 of 59,
  Word contracts 65 of 66, and the spreadsheet questions 5 of 5.
- **Limits:** 10 made-up, tidy documents a set can show a broken path, not a small difference. No larger
  model was compared. The customer's real documents belong in the set before anyone relies on it.
- **Cost:** one path is chosen for a whole file, so a scanned page with a few typed words can be lost
  as text. A document uploaded twice is read twice.
- **To reverse:** change `route` in `src/lib/extract.ts`, and run `pnpm formats` before and after.
- **Date:** 2026-12-29. [`docs/documents.md`](../../docs/documents.md),
  [`src/lib/formats.ts`](../../src/lib/formats.ts)

## D36

**Conversations are kept on the server, and one turn serves every channel.**

- **Why:** a history kept in the browser can't go on from a phone. SMS, WhatsApp and Slack need the
  same answer as the web, so the turn can't live in the web's route.
- **Decision:** `prepare` in `src/lib/assistant.ts` builds the turn, and only the call that runs it
  differs: `streamText` on the web, `generateText` on a channel that waits. `conversations` holds each
  one with its person, and each message with its channel. The server's copy is the conversation. The
  browser adds only what comes after the last message both hold.
- **Guards:** every statement matches the person. A turn makes the row before the reply and only
  updates it after, so a late reply can't bring back a deleted chat. Messages are added in SQL, so 2
  channels saving at once both land.
- **A failed or stopped turn saves nothing.** Half a stopped reply stays in the browser and is saved
  with the next turn, because the person saw it.
- **Cost:** WorkBot now stores what people write to it, for 30 days after the last message. Until now
  it stored only facts about them. A conversation keeps its newest 200 messages. A chat started on
  another channel isn't in the browser's list yet.
- **To reverse:** the browser still keeps its copy, so dropping the table returns the web chat to
  what it was. The other channels would lose their history.
- **Date:** 2026-12-29. [`src/lib/assistant.ts`](../../src/lib/assistant.ts),
  [`src/lib/history.ts`](../../src/lib/history.ts), [`docs/security.md`](../../docs/security.md)

## D37

**A phone or Slack account joins a person by a one-time code, never by a matching number.**

- **Why:** a number or a name is a claim, and a number changes hands. Holding both accounts is proof.
- **Decision:** the chat page, or the settings page for Slack, shows a code. Sending `link <code>`
  from the other account links that address to the person and their conversation. Until then the
  address is a person of its own, such as `whatsapp:+15105550142`, with the public's tools.
- **The code:** 8 characters without look-alikes, stored as its hash, valid for 10 minutes and once.
  A person has one at a time. 5 tries in 10 minutes for each address.
- **A linked user has their full role,** read at each message and stored nowhere. A lost phone has it
  too. Asking for a confirmation before a write is the next protection to add.
- **A link ends with the key.** It holds while a key the person had when linking is live, so revoking
  someone's keys cuts off their phone, and a new key doesn't restore it. The cost: after a change of
  key, people link again.
- **Linking again moves the address.** Nothing is merged: the older conversation stays with its person.
- **Unlinking** works by the message `unlink` and from the settings page, since someone can be tricked
  into sending a stranger's code.
- **Date:** 2026-12-29. [`src/lib/channels.ts`](../../src/lib/channels.ts),
  [`docs/security.md`](../../docs/security.md#phones-and-slack)

## D38

**A phone's message is answered by a workflow, and the webhook only checks it and hands it over.**

- **Why:** Twilio waits 15 seconds at most, and a model's turn can take longer. A reply also has to
  survive a provider that is down.
- **Decision:** the webhook checks the signature, keeps the message under Twilio's id and starts
  `channel-reply`. Each part is a step, so a failed send repeats only the send.
- **4 steps:** the turn, the queued reply, the send and the memory. Inngest keeps what a step returns,
  so the turn doesn't return the assistant's words: the next step reads them from the conversation.
  Only WorkBot's fixed texts, such as the notice about a limit, pass between steps. The cost: if the
  person deletes the chat between the 2 steps, the reply fails.
- **Sending twice:** a reply with Twilio's id is never sent again. A crash between Twilio accepting it
  and the id being stored could repeat it. The report's address carries our own id, so a report that
  arrives first closes that gap.
- **No SDK.** Twilio advises its own library for the signature. We need one HMAC and one form-encoded
  request, against a package that brings axios and 5 others. Ours takes the example in the SDK's tests.
  The cost: if Twilio changes how it signs, we change ours by hand.
- **WorkBot only answers.** Nothing collects the opt-in WhatsApp asks for before a business writes
  first. A long reply is cut at 1,600 characters, and stays whole in the chat.
- **Not tried for real:** no Twilio account has been connected. The tests run against a stand-in.
- **Date:** 2026-12-29. [`src/inngest/channel-reply.ts`](../../src/inngest/channel-reply.ts),
  [`src/lib/outbound.ts`](../../src/lib/outbound.ts), [`docs/config.md`](../../docs/config.md#sms-and-whatsapp)

## D39

**Slack goes through Vercel's Chat SDK, with its state in our own table.**

- **Why the SDK here, and none for Twilio (D38):** Slack needs more than a signature. It wants an answer
  in 3 seconds, delivers again, sends a mention twice, and has its own text format. The same code could
  serve Teams or Google Chat.
- **State:** the SDK's Postgres adapter brings its own driver and tables, outside our tenants' policy.
  `chat_state` holds it instead, one statement for each operation.
- **A filter before the SDK.** Slack sends every message of a channel. The SDK looks up and keeps each
  author's name before it asks whether the message matters, so ours drops the others first.
- **The conversation belongs to the thread,** not to its first author, because several write in it. A
  link gives an author their role and, in a direct message, their memories.
- **The author's full role, in public.** The reply is theirs to share, like anything they post. A
  channel shared with another company gets the public's tools.
- **Every waiting message gets its own turn.** The SDK hands over the newest with the others beside it.
  Joining them would mix authors with different roles.
- **A code typed in a channel is used at once,** so nobody else who reads it can.
- **Cost:** a turn runs after the response, not in Inngest, so a server that stops loses the reply. The
  SDK is 2 packages that move together, and brings Slack's client and axios.
- **Not tried for real:** no Slack workspace has been connected. The tests run against a stand-in.
- **Date:** 2026-12-30. [`src/lib/bot.ts`](../../src/lib/bot.ts),
  [`src/lib/chat-state.ts`](../../src/lib/chat-state.ts), [`docs/channels.md`](../../docs/channels.md)

## D40

**`hand_off` is the first tool the public may write with, and the model chooses only its reason.**

- **Why:** some conversations need a person, and the customer shouldn't start again. Until now a caller
  with no role could only read.
- **Decision:** it files a high-priority request for the customer's `handOffs` team. The conversation,
  where to reply and the team come from the turn's context (`withTrace`) and the customer's file, so no text
  can attach someone else's chat or choose where a reply goes.
- **Limits in the database, not in the prompt:** a unique index keeps one open request for each
  conversation, and there are 5 a day for a person and 10 for an address.
- **A visitor who isn't signed in on the web** has no address, so the tool refuses until they have written
  an email themselves. It is taken from their message, not from the model.
- **The turn's tool calls are kept on SMS and WhatsApp,** as on the web. The course kept only the text at
  first, and the model doubted its own "I've filed it" and filed again. Slack's threads are shared between
  roles, so there only the hand-off's call is kept.
- **Only SMS and WhatsApp are told "this is a customer".** The course told every signed-out caller, and its
  chat eval fell from 0.94 to 0.80, because those cases expect the web to name the team.
- **Replies are formatted by us,** from the Markdown tree the Chat SDK parses, not by asking the model: the
  line that tells it how to write is a courtesy.
- **Cost:** a copy of the conversation outlives the chat's 30 days, inside the request, and nobody can reply from WorkBot.
- **Asking again adds to the open request** what was said since, each message once. It doesn't use the day's
  limit, and nothing tells the team that the request grew. It stops at 60,000 characters and says so, so
  that nobody can fill it without end.
- **To reverse:** take the tool out of `toolsFor`. The requests stay.
- **Date:** 2026-12-30. [`src/lib/handoff.ts`](../../src/lib/handoff.ts),
  [`src/lib/channel-format.ts`](../../src/lib/channel-format.ts), [`docs/channels.md`](../../docs/channels.md)

## D41

**An admin can read a conversation that a phone or Slack took part in, and no other.**

- **Why:** someone has to be able to see why a customer got an answer. Until now nobody could open another
  person's chat.
- **Decision:** the rule is in the query, not on the page: `src/lib/history.ts` finds a conversation only
  if one of its messages came by a channel other than the web. The page shows it whole, with each tool's
  result, because an answer can't be judged without what it was based on.
- **What it costs:** an employee who continues a web chat on their phone opens all of it, the web part
  too. The app says so beside the code. Someone who only texts the number has to learn it from the
  customer's privacy notice.
- **Left out:** a record of which admin opened what. It needs a table, and there are few admins. A stricter
  customer, such as a clinic, would ask for it.
- **Against every conversation:** it would help support more, and employees would lose the privacy of their
  own chats.
- **Date:** 2026-12-30. [`src/lib/history.ts`](../../src/lib/history.ts),
  [`docs/channels.md`](../../docs/channels.md), [`docs/security.md`](../../docs/security.md)

## D42

**A document sent to the API is read by the approval workflow, and the caller follows an address.**

- **Why:** the endpoint read the document while the caller waited, 2 model calls or more. A slow model or a
  deploy lost the work, and nothing tried it again.
- **Decision:** the request only checks the document, keeps it in `inbox` and sends the event the admin upload
  already sent. It answers 202 with `/api/documents/<id>`. There is one way to read a document in the
  background, not 2.
- **Doubtful fields wait for a person,** as in the inbox, for up to 3 days. The endpoint used to file at once
  and mark them.
- **Text and pages are kept like files,** as rows of `inbox` with their own media type. A page is fetched once
  by the run and its text replaces its address, so both model calls read the same page.
- **What it costs:** callers have to change, from a 201 with the request to a 202 they follow. The API needs
  Inngest: without it, it answers 503. A doubtful document that nobody reviews expires unfiled.
- **Left out:** the new-request page still reads its document in the request, because the person waits to land
  on the request. Investigating a request is the next to move. Both are named in `docs/execution.md`.
- **To reverse:** call `ingest` in the route again. It is still what the new-request page uses.
- **Date:** 2026-12-31. [`src/app/api/documents/route.ts`](../../src/app/api/documents/route.ts),
  [`src/inngest/document-approval.ts`](../../src/inngest/document-approval.ts),
  [`docs/execution.md`](../../docs/execution.md)

## D43

**Every background function has a cap, one layer retries, and a run that gives up is kept for a person.**

- **Why:** one sender with 500 documents could take every place, and a run that failed for good was only an
  error on a row, or nothing at all for a schedule.
- **Caps:** documents run 2 steps at a time for each sender and 10 in all, replies 1 for each phone and 20 in
  all, and each schedule 1. They are Inngest's own limits, not a queue of ours.
- **Retries:** Inngest tries a failed step 3 more times. The AI SDK's retries are off in those 2 functions,
  because 2 layers multiply the calls just when the provider is struggling. An error the provider marks as
  final ends the run at once.
- **Dead letters:** a row in `dead_letters` with the run's ids, its owner and the redacted error. An admin sends
  it back once from `/admin/jobs`. There is no button to dismiss one: a problem can't be hidden, and it goes
  after 30 days. The alert team hears once an hour how many arrived, not once for each.
- **What it costs:** a phone reply that fails in the middle of its tool calls starts over, so its calls are paid
  again, and a note it had already saved is saved twice. Tickets and hand-offs aren't repeated. A reminder
  sent back repeats the notices the first run sent.
- **Lowered the same day** to 5 in all for each of the 2, the most that Inngest's free plan gives the whole account.
  Its docs say the plan sets the highest cap a function may ask for. Small senders wait longer for it: 40 s
  instead of 15 s for the last document in a free load test. Raise both with the plan.
- **To reverse:** take the `concurrency` out of a function, and `maxRetries` out of its calls. The table can stay.
- **Date:** 2026-12-31. [`src/lib/dead-letters.ts`](../../src/lib/dead-letters.ts),
  [`src/inngest/fail-fast.ts`](../../src/inngest/fail-fast.ts),
  [`docs/execution.md`](../../docs/execution.md)

## D44

**A sender keeps 2 places in the document queue, even when the others are empty.**

- **Why:** measured with 500 documents. With 2, the 4 small senders finished within 70 s of a 296 s backlog. On a
  free stand-in for the model, 5 places cut the batch from 62 s to 29 s, but the others' last document went from
  15 s to 24 s. People who send a few documents matter more than one bulk upload.
- **What it costs:** once the others are done, a bulk sender uses 2 of the 10 places, so its batch takes longer
  than it has to. Lending the empty places, or a lower priority for bulk work, would fix that. Neither is built.
- **The test is free unless asked:** `pnpm load` uses a stand-in, and only `--paid` spends money (about $0.20).
- **A slow queue raises an alert:** a failure left a dead letter, but a backlog was silent. The hourly watch now says
  how many documents have waited over 30 minutes to be read. It runs on Inngest, so it is silent when Inngest is
  down.
- **Not known:** how Inngest Cloud shares the places. The measurement is from its dev server.
- **To reverse:** change the limit in [`src/inngest/document-approval.ts`](../../src/inngest/document-approval.ts) and
  run `pnpm load` again.
- **Date:** 2026-12-31. [`docs/execution.md`](../../docs/execution.md#the-load-test)

## D45

**A request and its event are one write, and whoever cares about it reads the event.**

- **Why:** the code that filed a request also had to call the analytics, by hand in 5 places, and nobody told the
  team. An event sent after the write can be lost, and one sent before it can be about nothing.
- **How:** one SQL statement writes both rows. 2 consumers, notifications and analytics, each read the events in
  order from their own position in Postgres.
- **When:** right after a request is filed, and every 15 minutes. The course's every minute would pass Inngest's
  free plan and never let the Neon database sleep. An event waits up to 15 minutes only when the first try missed it.
- **Who hears:** the team, for every request, also one filed by someone on it, because WorkBot doesn't know who is on
  which team. The notice is a row in the outbox: nothing sends mail yet.
- **A deleted request is skipped,** by the notice and the analytics.
- **Analytics keeps the browser's random id,** so a visit can still be tied to its request. The numbers rise from this
  change on: `POST /api/requests` and hand-offs weren't counted before. The cost of a document filed from the page
  is no longer sent; it is in the traces.
- **A service that is out raises an alert:** its events wait instead of failing, which would be silent. The hourly watch
  says how many have waited over 30 minutes, and for which consumer.
- **Kept 30 days,** and never deleted before both consumers have read it.
- **What it costs:** 2 tables, and a rule about transactions that a restore on another server has to respect.
- **To reverse:** make `fileRequest` a plain insert and call `track` where requests are filed.
- **Date:** 2026-12-31. [`src/lib/events.ts`](../../src/lib/events.ts),
  [`docs/execution.md`](../../docs/execution.md#events)

## D46

**A web reply is copied to Postgres while it is written, so a page that lost it can pick it up.**

- **Why:** a reload in the middle of a reply lost the question and the answer.
- **How:** numbered parts, about 10 a second, that a new page reads from the first and follows to the end. The AI SDK's
  guide keeps them in Redis. Ours are in Postgres: a second store to run and secure isn't worth a few seconds of text.
- **After a reload** the page goes back to a chat only while its reply is being written. Otherwise it opens a new one.
- **Closing the page doesn't stop the reply.** It is finished, saved and paid for: the server can't tell a reload from a
  goodbye.
- **Stop does.** It names its reply and takes the parts away; the writer finds out within about a second and aborts the
  model. The course doesn't say that Stop breaks. The half reply stays in that browser alone.
- **The parts can hold internal documents,** so they go a second after the reply is saved, and only the person who asked
  can read them: after a sign-out there is nothing to replay. A reply whose server stopped isn't replayed after 10
  seconds of silence, and is deleted when the next reply starts, or that night.
- **A lost connection resumes too,** when the person comes back to the tab. One that drops while they watch shows an
  error, and Retry asks again.
- **What it costs:** a table that is written about 10 times a second for each reply. The reply never waits for it.
- **To reverse:** take `startReply` out of the chat route, and `resume` and `stopReply` out of the chat. Drop the table.
- **Date:** 2026-12-31. [`src/lib/resumable.ts`](../../src/lib/resumable.ts)

## D47

**Live calls run on a WebSocket server of their own, and Postgres carries the text between servers.**

- **Why:** a call can outlast a function, and a listener needs a process that stays up. With several servers, a note has to
  reach the one that holds the caller.
- **How:** `NOTIFY` on a channel for each customer, and every server listens. No Redis: the database is there already.
- **The app publishes what was said, not the page.** In the course the page does. A page could make up a line that WorkBot
  never said.
- **Calls aren't kept,** as in the course: another store of what people say would have to be protected and deleted. Whoever
  opens the page late misses the beginning.
- **The caller is told** that the team can follow and write. The course doesn't say it.
- **A note is shown, not spoken,** with the writer's name, and the model doesn't see it.
- **A viewer watches, an agent writes.** Access is checked again every 30 seconds, so it ends within a call.
- **No Dockerfile and no host yet.** `docs/execution.md` says what one needs. Until then the deployed site has no live calls.
- **The schema is applied under a lock,** held by a transaction, which a pooler respects and a session's lock doesn't.
- **What it costs:** the `ws` package, a second process to run, and a channel that any session of the database can hear.
- **To reverse:** unset `REALTIME_URL`. The voice line works without it.
- **Date:** 2026-12-31. [`src/lib/realtime.ts`](../../src/lib/realtime.ts), [`src/lib/calls.ts`](../../src/lib/calls.ts),
  [`docs/execution.md`](../../docs/execution.md#live-calls)
