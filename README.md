# plank-fde-training

Your project for Plank's [AI FDE Course](https://joinplank.com/ai-fde-course).

One repository for the whole course. Day 1 scaffolds it, and every day after
adds to it: WorkBot, an enterprise workflow platform, grows here week by week.
There are no per-day folders. The project is the deliverable.

## How verification works

When you finish a day, open the day's page in the course and press
**Verify Day N**. Plank reads this public repository (it never writes to it)
and checks whether the commits since your last verified day are broadly that
day's work. What the day ships is the yardstick, and partial progress counts.
Days verify in order.

Keep commits small and messages honest. They are what the check reads.

## Structure

Yours to decide. From Week 6 the course moves WorkBot into a config-first
monorepo, so a layout with room for several apps and shared packages saves a
move later.

## Your profile

Every verified day appears on your public profile at
`joinplank.com/fde/<your-github-login>`, with what you shipped and the skills
it added. The repository description links to it; add the same link as the
repository's website so it shows under the name.

## Terminal tools

Run these from the repository root. A paid tool calls the Anthropic API with
`ANTHROPIC_API_KEY` and costs money on every run. A free one costs nothing, or
runs on your Claude Code subscription. A mixed one is free by default and costs
money only where its description says.

| Command                  | Usage                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Cost  |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `pnpm chat`              | `pnpm chat [--provider name] [--model id]`: talk with WorkBot in the terminal. `/help` lists its commands, and piped lines work too. The default `claude-cli` provider uses your subscription; `--provider anthropic` spends the API key, and `/investigate` always does.                                                                                                                                                                                                                                                                                              | mixed |
| `pnpm explain`           | `pnpm explain "<question>" [--model id]`: answer a question through the researcher, writer and editor agents, printing the trace. Runs on your Claude Code login, not the API key.                                                                                                                                                                                                                                                                                                                                                                                     | free  |
| `pnpm knowledge:index`   | `pnpm knowledge:index`: rebuild the knowledge base's search index from `content/knowledge`. Free with words-only search; with `VOYAGE_API_KEY` set, Voyage charges per token.                                                                                                                                                                                                                                                                                                                                                                                          | mixed |
| `pnpm compare:retrieval` | `pnpm compare:retrieval`: answer 10 questions two ways, from the best chunks and from the agents, and print each graded pair with its tokens. Run it once, on purpose.                                                                                                                                                                                                                                                                                                                                                                                                 | paid  |
| `pnpm browse`            | `pnpm browse --start <url> "<task>" [--steps n]`: drive a headless browser from screenshots until the task is done. Each step is a Haiku call.                                                                                                                                                                                                                                                                                                                                                                                                                         | paid  |
| `pnpm scrape`            | `pnpm scrape <url> [--pages n] [--limit n]`: read a page and the pages its next links lead to, and print the supplier records as JSON. Each page is a Haiku call.                                                                                                                                                                                                                                                                                                                                                                                                      | paid  |
| `pnpm rule`              | `pnpm rule "<what the rule should do>" [--approve] [--provider anthropic]`: the model proposes one rule in the rules language, checked by the parser and the schema, and a dry run lists what it would change on the stored records. Only `--approve` appends it to the customer's rules file.                                                                                                                                                                                                                                                                         | free  |
| `pnpm channels:send`     | `pnpm channels:send whatsapp\|sms <number> "<message>"`: a message to WorkBot on this machine, signed as Twilio signs it, with a number reserved for fiction ([steps](docs/channels.md#try-it-on-your-machine)). The answer spends the API key.                                                                                                                                                                                                                                                                                                                        | paid  |
| `pnpm users`             | `pnpm users [add "<name>" [--role viewer\|agent\|admin] [--service] / key "<name>" / revoke "<name>" <last 4> / connect "<name>" / disconnect "<name>" / reseal]`: the people and services of `CUSTOMER` in the database `DATABASE_URL` names, and their keys, each shown once; the first admin is made here; `connect` keeps a person's own GitHub token, sealed, and `reseal` moves the tokens to a new `SECRETS_KEY`                                                                                                                                                | free  |
| `pnpm generate`          | `pnpm generate [--check]`: write the files of each entity described in `content/entities/` (its table, module, API route and test, and page), and remove the generated files no description asks for. `--check` writes nothing and fails on a difference; `pnpm check` runs it.                                                                                                                                                                                                                                                                                        | free  |
| `pnpm extract`           | `pnpm extract <file or url> [--as invoice, email, letter, job or contract]`: read a document into its record, with a confidence per field. Without `--as`, a first call classifies it.                                                                                                                                                                                                                                                                                                                                                                                 | paid  |
| `pnpm eval`              | `pnpm eval [--task chat\|extract\|triage\|security\|all] [--only kind-or-ids] [--smoke] [--runs n] [--prompt name@version] [--gate] [--record] [--report file.md]`: run each task's eval on its production route (the golden set with the judge, the labeled documents, the triage messages) and print a row per case, a mean per task and the overall mean. `--smoke` runs only the 18 cases marked smoke; `--gate` exits 1 on a hard failure or a mean under 0.7; `--record` appends to `content/eval/scoreboard.jsonl`; `--report` writes the pull request comment. | paid  |
| `pnpm eval:calibrate`    | `pnpm eval:calibrate [--collect n]`: with `--collect`, write n chat replies to `content/eval/labels.json` for a person to score; without it, have the judge score the same replies and print "Agreement k of n" and the average offset.                                                                                                                                                                                                                                                                                                                                | paid  |
| `pnpm eval:generate`     | `pnpm eval:generate --task chat\|triage\|extract --count n`: write n candidate cases into `content/eval/candidates/` (git ignores it) for a person to review before any joins a set.                                                                                                                                                                                                                                                                                                                                                                                   | paid  |
| `pnpm frameworks`        | `pnpm frameworks [--only name] [--topic id] [--thread id]`: run the research agent on each framework (langgraph, claude, openai) or the one named, over the topics in `content/eval/topics.json`; save each report under `.data/frameworks/`, and print a row per run and the totals per framework. claude runs on the Claude Code login, the others on the API key. A langgraph `--thread` that stopped midway continues from its last saved node.                                                                                                                    | paid  |
| `pnpm extract:eval`      | `pnpm extract:eval`: classify and extract the 18 labeled documents, and print the kinds and fields right. Chrome renders them, so it needs Chrome.                                                                                                                                                                                                                                                                                                                                                                                                                     | paid  |
| `pnpm formats`           | `pnpm formats [--set invoices\|contracts\|sheet] [--save <dir>]`: measure each way WorkBot reads a file, on made-up invoices, Word contracts and a spreadsheet ([results](docs/documents.md)). It needs Chrome. `--save` writes the files instead and is free.                                                                                                                                                                                                                                                                                                         | paid  |
| `pnpm routes`            | `pnpm routes [--task chat\|extract\|triage] [--size small\|large] [--runs n]`: run the chat, extraction and triage evals on a model size, and print a table of score, sd, cost per case, p95 and calls, read from the traces (tenant `routes`). The sizes not run read "not measured".                                                                                                                                                                                                                                                                                 | paid  |
| `pnpm load`              | `pnpm load [--paid] [--scale <share>]`: flood the document queue with one noisy sender and 4 others, 500 documents in all, and check that nobody is stuck and nothing is lost ([results](docs/execution.md#the-load-test)). It needs Postgres on this machine, and runs an app, an Inngest and a database of its own. Free, with a stand-in for the model. `--paid` reads them with Haiku.                                                                                                                                                                             | mixed |
| `pnpm video`             | `pnpm video <file> [--every n] [--ask "<question>"]`: read a recording frame by frame, print its timeline, and answer `--ask`. Needs `ffmpeg` and `ffprobe`.                                                                                                                                                                                                                                                                                                                                                                                                           | paid  |
| `pnpm realtime`          | `pnpm realtime [--port <3301>] [--host <localhost>]`: the WebSocket server of live calls, for `/voice` and `/admin/calls`. Run it beside `pnpm dev`. Needs a `postgres://` `DATABASE_URL`.                                                                                                                                                                                                                                                                                                                                                                             | free  |
| `pnpm github:probe`      | `pnpm github:probe`: connect to GitHub's MCP server with `GITHUB_TOKEN`, read-only, list the issue tools, read one page of `GITHUB_REPO`'s issues with the time of each step, then show the error a bad token gets. GitHub's server, no model calls.                                                                                                                                                                                                                                                                                                                   | free  |

## Integrations

WorkBot reaches the customer's ticketing system through GitHub's own MCP server
(`src/lib/mcp.ts`). With `GITHUB_TOKEN` (a fine-grained token for one repository,
Issues read and write) and `GITHUB_REPO` set, an Inngest function copies the
issues into Postgres every 15 minutes and reconciles them in full each night,
and with `GITHUB_WEBHOOK_SECRET` set, `POST /api/webhooks/github` takes GitHub's
issues deliveries between pulls. `/admin/tickets` shows the copy and the median
lag by each path. The terminal chat gets `find_ticket`, `find_contact`,
`file_ticket` and `comment_on_ticket`, each write once per key. Without them, all of it is off. Why this route, and what the others would
cost: [`docs/integrations.md`](docs/integrations.md). The copy, its paths, its rules and its cache,
with their measurements and what isn't built: [`docs/data-layer.md`](docs/data-layer.md).

WorkBot also answers by SMS, on WhatsApp and in Slack: [`docs/channels.md`](docs/channels.md) has how it
behaves, how to try it with `pnpm channels:send` and no account, and what going live needs.

Which operations are requests, streams, jobs or workflows, how to follow a document sent to
`POST /api/documents`, and what is still in the wrong place: [`docs/execution.md`](docs/execution.md).

What a customer's security reviewer asks, with the code behind each answer and what isn't built:
[`docs/security.md`](docs/security.md).

To bring up a tenant, add a rule or add an entity, follow the steps in
[`docs/config.md`](docs/config.md).

## Deploy

WorkBot runs on three services, and each environment gets its own set:

- **Vercel** hosts the app. Every pull request gets a preview deployment,
  which is the staging environment; the production branch, `main`, is
  production.
- **Postgres with pgvector**, on Neon, holds the data (`DATABASE_URL`). Its
  Vercel integration gives each preview a Neon branch of its own, so a
  preview never writes to production's database. The app creates its tables
  on startup.
- **Inngest Cloud** runs the workflows (the document approval, the morning
  reminders, the hourly watch and the nightly deletion of old data). Its Vercel integration sets
  `INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY` for production and preview,
  and syncs the functions from `/api/inngest` on every deploy. Set `INNGEST_SERVE_ORIGIN` in
  production to the public address, such as `https://example.vercel.app`: otherwise Inngest calls
  the deployment's own address, which Vercel's login protects, and nothing ever runs. After the first deploy,
  check that `workbot` is under Apps in its dashboard. Leave both
  keys out of `.env.local`: without a signing key, local runs use the dev
  server (`pnpm inngest`).

`.env.example` lists every key, and which are optional. Set them in each
Vercel environment, not only production: `ANTHROPIC_API_KEY` (and
`ROUTES`, only to override the routing table), the PostHog keys, `VOYAGE_API_KEY`, `BRAVE_SEARCH_KEY`,
`SECRETS_KEY` (seals the GitHub tokens people connect),
`RATE_LIMIT_PER_HOUR` and `ALERT_DAILY_DOLLARS`, the day's spend past which
the watch alerts ops.

To release:

1. Run `/pre-deploy` in Claude Code. It runs the type check and the tests,
   looks for stray `console.log` calls, checks the environment variables,
   and reports a pass or fail verdict.
2. The first time, make an admin in the deployment's own database: `pnpm users add "<name>"
--role admin`, with its `DATABASE_URL` ([`docs/config.md`](docs/config.md#users-roles-and-keys)).
3. Merge to `main`, or run `vercel --prod` from a project with the keys set.
4. Check that the Inngest dashboard lists the functions synced from the new
   deployment.

What the deployment keeps about people: model traces hold counts and costs,
never prompts or replies; analytics events hold ids; and memories are kept
per visitor, who can erase them. A nightly job deletes traces after 90 days and
an uploaded file 30 days after its run ends; a customer's file can change both
([`docs/config.md`](docs/config.md#retention)).
