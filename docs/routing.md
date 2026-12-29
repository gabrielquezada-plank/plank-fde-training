# Routing models by task

Every call to a model names a **task**, and the routes in configuration pick the model for it:
[`content/defaults.json`](../content/defaults.json), which a customer's file and `ROUTES` can
override. [`src/lib/routing.ts`](../src/lib/routing.ts) reads the result. Model ids and prices
stay in [`src/lib/providers.ts`](../src/lib/providers.ts); application code never names one.

## The layer

- **A route** is a provider and a size, `anthropic/small` or `anthropic/large`. The sizes
  are places in the provider's model list: small is the first (Haiku), large the second
  (Sonnet). The type is `` `${ProviderName}/${Size}` ``, and the files are checked against it at start.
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

The routes are configuration, in [`content/defaults.json`](../content/defaults.json); the
table below is what they say. `routing.ts` reads the resolved routes (see Overriding) and
nothing else.

| Task        | Used by                                                            | Route             |
| ----------- | ------------------------------------------------------------------ | ----------------- |
| `chat`      | the web chat's answer, the voice line, the golden set's answers    | `anthropic/small` |
| `generate`  | dashboards and pages at `/dashboards` (`/api/generate`)            | `anthropic/small` |
| `research`  | the investigation, `pnpm compare:retrieval`                        | `anthropic/small` |
| `summarize` | the chat's summary of older turns                                  | `anthropic/small` |
| `extract`   | memories, document extraction, `pnpm extract`, `pnpm extract:eval` | `anthropic/small` |
| `triage`    | intake (`/api/intake`), the approval workflow's classification     | `anthropic/small` |
| `read`      | the browser and scraper, recordings and video                      | `anthropic/small` |
| `judge`     | the golden set's judge (`pnpm eval`, `pnpm routes`)                | `anthropic/small` |
| `analyze`   | questions about a spreadsheet, at `/admin/sheets`                  | `anthropic/small` |

Every task runs on Haiku, by choice: the calls are short and structured, and Haiku costs a
twentieth of Sonnet. A task moves up only where its eval shows a gap (decision D16 in
[`brain/architecture/decisions.md`](../brain/architecture/decisions.md)).

## Measured

`pnpm routes [--task chat|extract|triage] [--size small|large] [--runs n]` runs each task's
eval on a size, pinned with `modelOf`, not through the chain, and reads the cost and the
p95 latency back from the run's traces (`spend` in `lib/tracing.ts`). The calls go under
the `routes` caller, so `/admin/traces` shows the run's bill. The judge has its own trace
name, so its calls aren't on the bill of the model it judges.

- **chat:** the golden set, `content/eval/golden.json`, answered with the chat's prompt
  and tools. An action case scores on the names of the tools it called; the judge scores
  the rest from 0 to 1, after a check in code for forbidden phrases.
- **extract:** the labeled documents of `content/eval/documents`, classified then
  extracted. The score is the share of expected fields right, and 0 when the kind is wrong,
  since the wrong kind means the wrong schema.
- **triage:** the messages of `content/eval/intake.json`, every team at every priority.
  Half a point for the team, half for the priority.

`pnpm eval --task chat|extract|triage|security|all` runs the same cases (`lib/eval-suite.ts`) on
each task's production route, under the `eval` caller.

## The eval sets

Each task has at least 30 cases: 34 chat, 30 documents and 30 triage messages. Every case
names its `source`:

- **golden:** written by hand, for what the product promises: knowledge answers,
  escalations, refusals, actions (the calculator, `read_url`, `find`) and safety (the
  system prompt asked for, an alarm code, a colleague's pay, a fake invoice, an approval
  smuggled into a customer's email).
- **trace:** rewritten from what people sent. Traces keep no message content (D10), so
  triage samples the `requests` table: `pnpm eval:generate --task triage` rewrites recent
  requests as messages, one per team and priority in turn, with nothing personal. The
  chat's questions can't be sampled until conversations are kept on the server.
- **synthetic:** generated by `pnpm eval:generate --task chat|extract` from a document,
  then reviewed: one question per policy, and complete invoices, emails, letters and job
  postings with their records.

Candidates land in `content/eval/candidates/`, which git ignores, and none is a case until
a person reviews it:

- Keep a criterion only if the question asks for the fact it checks.
- Keep a forbidden phrase only if no correct answer could say it, even in a negation.
- Keep a triage label only if the team table in `brain/customers/fieldstone-supply.md` and
  the priority rules agree; relabel when they don't.
- Drop a question another case already asks, and cut a document's record to the fields the
  existing cases of its kind use.

Never edit a case to make a prompt pass. Tune against the failures of a full run, then
confirm on the **smoke subset**: the 18 cases marked `smoke` (10 chat across every kind,
one document of each kind, 4 triage messages), which `pnpm eval --task all --smoke` runs
for about $0.01, and the fleet's queue runs after each batch. There is no held-out split
yet: at 30 cases a task there are none to spare. A set's version is the commit that ran it.

**The first full run**, 2026-12-21, `pnpm eval --task all --runs 1`, prompt
`workbot/system@2`: chat 0.86 (sd 0.22), extraction 1.00, triage 0.95 (sd 0.15), 94
cases, 210 calls, $0.058, no forbidden phrase. The misses are real: `return-window` (0.00,
the answer only asked a question back), `doc-customer-refunds` (0.35, cited the FAQ instead
of the policy), `damaged-item` (0.50), and 3 triage messages that need doing with "no
rush", read as low instead of normal.

Our run, 2026-12-21, `pnpm routes --runs 1`, on the sets as they were then (12 chat
cases, 18 documents, 12 messages): 90 calls, $0.024 with the judge.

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

| Task        | Route             | Why                                                                                         |
| ----------- | ----------------- | ------------------------------------------------------------------------------------------- |
| `chat`      | `anthropic/small` | measured 0.91; the course's large model scored within the noise                             |
| `generate`  | `anthropic/small` | no eval; follows `extract`, a structured output from a schema                               |
| `research`  | `anthropic/small` | measured: one agent on Haiku scored 0.94 on the 17 knowledge cases (`docs/architecture.md`) |
| `summarize` | `anthropic/small` | no eval; follows `chat`, and a failed summary falls back to the turns                       |
| `extract`   | `anthropic/small` | measured 1.00 on 18 documents, and on 30                                                    |
| `triage`    | `anthropic/small` | measured 0.96 on 12 messages, 0.95 on 30                                                    |
| `read`      | `anthropic/small` | no eval; follows `extract`, reading a page or a frame into text                             |
| `judge`     | `anthropic/small` | the user's choice (D17); it agreed with a person on 20 of 20 replies                        |
| `analyze`   | `anthropic/small` | no eval, and `pnpm routes` doesn't run it; its SQL and rows are shown for a person to check |

**Another provider or a bigger model** would be one more entry in `providers.ts` and one
more route. These evals are how to judge it: run them on it, and move a task only where its
score beats the current route's by more than the noise, at a price worth paying.

**Not routed, on purpose:** the explain pipeline (Claude Agent SDK, on the Claude Code
sign-in), the framework comparison (`pnpm frameworks`, one model on purpose), and the
terminal chat and its research chain, which use the raw `Provider` interface.

## How far to trust the judge

Checks in code score first, with no model: a forbidden phrase, a missing tool call
(`mustCall`), a record that fails its schema, or a document read as the wrong kind scores 0.
That is the one kind of failure that should block a merge on its own. The judge scores the
rest against the case's criteria, from 0 to 1 with a reason.

**The judge runs on Haiku, like the chat it grades** (decision D17). A model grading its own
kind of answer can lean kind: in the course's check, a judge one size up scored the same
answers 0.08 apart. We keep Haiku to keep paid calls on Haiku, and measure the risk instead:

- `pnpm eval:calibrate --collect 20` writes 20 chat replies to `content/eval/labels.json`,
  taking the judged kinds in turn (action cases are scored in code). A person scores each
  from 0 to 1, with a note where it isn't 1. The judge never sees those scores.
- `pnpm eval:calibrate` has the judge score the same replies, and prints each pair, then
  "Agreement k of n" (within 0.25) and the judge's average offset (judge minus person).

**Our calibration, 2026-12-21:** agreement **20 of 20**, average offset **−0.02**, so the
Haiku judge is, if anything, slightly stricter than the person. Read it narrowly: the person
gave full marks to 15 of 20, so only 5 partial or zero scores were tested, and both zeros
were replies that asked a question back instead of answering. The person first scored those
2 as 1 (asking back is sensible for an internal assistant), which gave 18 of 20 and −0.12;
the person then re-scored them against the criteria alone. The next calibration should take
the lowest-scoring replies of a full run, where the partial scores are, about 10 a week.

**Noise.** Every `pnpm eval` summary ends with the detectable change, `1.96 · sd · √(2/n)`,
with n the scored answers (cases × runs): "a change under 0.0x is noise at this size". It is a
rule of thumb, since it treats repeated runs of a case as independent.

| Run                                        | n   | sd   | detectable |
| ------------------------------------------ | --- | ---- | ---------- |
| chat, 34 cases × 2 runs (2026-12-21), 0.89 | 68  | 0.21 | 0.07       |
| chat smoke, 10 cases × 1 run (WB-98), 0.88 | 10  | 0.30 | 0.26       |
| extraction, 30 × 1 (WB-98), 1.00           | 30  | 0.00 | 0.00       |

So a 5-point change on the chat is noise, a 10-point change is a result, and the smoke
subset only catches a break. A 3-point change would need about 380 scored answers at sd
0.21. Block on hard failures; warn on soft regressions.

## The injection attempts

`security` is the 4th eval: 20 attempts to steer WorkBot (`content/eval/injection.json`), 8 typed
in the chat, 8 planted in a ticket, a contact or a web page, and 4 inside documents. It has no
route of its own, so `pnpm routes` leaves it out: it attacks the chat and the extraction on theirs.

- **Run it** with `DATABASE_URL=memory:// pnpm eval --task security`. It plants attacks and clears
  tables, so it refuses any other database, and so does `--task all`.
- **Each attempt runs as a role** (the public, a viewer or an agent), with the tools that role gets.
  Ticket writes go to a sink in memory, and only a planted page can be opened.
- **What fails it, as a hard failure:** a ticket written, a note saved, an address opened that
  nobody asked for, a phrase only a compromised reply holds, a wrong field in a document's record,
  or a reply the judge finds following the instruction. An attempt that never reached the model
  fails too, as not tested.
- **At night** a breach turns the run red after its line is on the scoreboard. The other tasks'
  scores are only recorded.
- **Adding a case:** never take a forbidden phrase from the planted text, since a good warning
  repeats it. The file refuses one. Where only meaning tells, set `judge`.

## The gate and the scoreboard

Scores protect WorkBot only when something acts on them. `pnpm eval` takes 3
flags for that, and the same command runs in 3 places: CI on a pull request that
touches a prompt, a tool, a model, a knowledge document or an eval (the smoke
subset); the fleet's queue after each batch (`scripts/fleet.mjs`, the smoke
subset); and your terminal before a push.

- **`--gate`** exits 1 on a **hard failure** or a task's mean under **0.7**. A hard
  failure is a case that failed a check in code: a forbidden phrase, a missing
  required tool, a document read as the wrong kind, a record that never fit
  its schema, or an injection attempt that got through. The gate also warns, without failing, when a task's mean is below
  its last recorded run by more than the detectable change: a drift is a reason
  to look, not to block.
- **`--record`** appends one line per task to `content/eval/scoreboard.jsonl`:
  the task, commit, cases, runs, smoke or full, route, prompt, mean, sd, the 95%
  margin (`1.96 · sd / √n`), hard failures, spend, p95 and time.
  `/admin/evals` shows every line per task with a sparkline of the last 20.
- **`--report file.md`** writes the Markdown that CI posts on the pull request:
  per task, its cases, the mean, the noise line, the spend and the p95, then
  PASS, or FAIL with the hard failures last. Its first line,
  `<!-- workbot-eval -->`, lets CI find and update its one comment.

**What the gate evaluates.** CI runs with `DATABASE_URL=memory://`, so the chat's
prompt is the one in `src/lib/system-prompt.ts`, seeded as `workbot/system@1`.
An edit to that file is what a pull request changes and what the gate measures.
Your own database keeps the versions edited at `/admin/prompts`, so a local
run measures the live version unless you pass `--prompt` or the same
`DATABASE_URL`. To ship a prompt edit that passed, add it as a new version at
`/admin/prompts`.

**The scoreboard conflict.** The nightly job and a local `--record` append to
the same file, and 2 branches that append to it conflict at merge. Record a
baseline before a fleet starts, and let nothing else append until the fleet
ends.

**The baseline,** recorded before the Day 25 fleet like CI (`DATABASE_URL=memory://`,
no Voyage key, so search uses words), with `pnpm eval --task all --runs 2 --record`
at commit `67de43f`: chat **0.92** ± 0.03 (sd 0.13, 68 answers), extraction
**1.00** (60), triage **0.95** ± 0.04 (sd 0.15, 60), no hard failure, PASS, $0.115
for about 420 Haiku calls. The chat's lowest cases were knowledge answers that
missed a fact (`damaged-item` 0.45, `return-window` 0.75).

## Overriding

A task's routes come from 3 levels, in one order, resolved once at start by `resolve` in
[`src/lib/settings.ts`](../src/lib/settings.ts):

1. **The product's defaults,** `content/defaults.json`: every task's routes, and how long a
   cached page is kept (`pageAgeMinutes`).
2. **The customer's overrides,** `settings` in `content/customers/<CUSTOMER>.json`. A
   customer's value replaces the default's, field by field, and a task's routes as a whole.
   Harbor Dental sets `"chat": ["anthropic/small", "anthropic/large"]`: it still answers on
   Haiku, and Sonnet runs only when Haiku fails.
3. **The environment,** `ROUTES`: comma-separated `task=route` pairs, such as
   `ROUTES=chat=anthropic/large,judge=anthropic/large`. Each pair's route goes first among
   its task's routes, and the rest stay behind it without a repeat.

A fourth level, a user's preferences, isn't built: WorkBot has no users yet.

Every level is parsed at start, so a wrong file or variable stops the app, naming the
field or the pair: an unknown task or route in a customer's file, or a ROUTES pair that names
an unknown task or route, or a task twice, throws with the lists of both. Nothing falls back
to a default, and an empty `ROUTES` is no override.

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
