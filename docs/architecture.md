# WorkBot's architecture, as built

WorkBot takes requests from a company's employees and customers, answers questions from its
knowledge base, and turns documents, calls and recordings into filed requests. This page is
for the engineer who will change it next: what runs, where the state is, which model does
what, and why each choice won over its alternative. Every claim names the file to check.

## The system

```mermaid
flowchart LR
  subgraph Clients
    Web["Web app<br>chat, requests, voice, admin"]
    Term["Terminal<br>pnpm chat, explain, scrape,<br>browse, video, extract, eval"]
    Api["API callers<br>/api/chat, intake, documents,<br>voice, generate, requests"]
  end
  subgraph Vercel["Next.js app on Vercel"]
    Routes["Route handlers and<br>Server Actions"]
    Lib["src/lib: agents, tools,<br>extraction, tracing, prompts"]
    Serve["/api/inngest"]
  end
  subgraph Inngest["Inngest"]
    Fns["document-approval,<br>reminders, watch"]
  end
  DB[("Postgres + pgvector")]
  Claude["Anthropic API<br>Haiku, Sonnet"]
  Outside["The web: guarded fetch,<br>Chrome via Playwright, ffmpeg,<br>Brave, Voyage, PostHog"]
  Web --> Routes
  Api --> Routes
  Term --> Lib
  Routes --> Lib
  Routes -- events --> Fns
  Fns -- "calls back" --> Serve
  Serve --> Lib
  Lib --> DB
  Lib --> Claude
  Lib --> Outside
```

The terminal calls `src/lib` directly. It can also answer through the `claude-cli` provider,
which runs `claude -p` on a Claude Code subscription. That is a local testing path, never
production (`src/lib/claude-cli.ts`).

## The agents

WorkBot is a hybrid. Each part uses the simplest pattern that handles its task.

| Agent                                                 | Pattern                                   | Model                                                                        | Tools                                                                            | What ends a run                                                   |
| ----------------------------------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Chat assistant (`api/chat/route.ts`)                  | One agent with tools                      | `chat` route, Haiku (`lib/routing.ts`)                                       | `find`, `ls`, `cat`, `grep` over the customer sections, `calculator`, `read_url` | 8 rounds (`MAX_ROUNDS`, `lib/providers.ts`)                       |
| Investigation analyst (`lib/investigate.ts`)          | Orchestrator with specialists             | `research` route, Haiku                                                      | the knowledge and web specialists as tools, `write_report`                       | 15 steps, $0.50, 300 s (`ANALYST_LIMITS`)                         |
| Knowledge and web specialists                         | Agents behind the analyst                 | Haiku                                                                        | knowledge tools; `web_search`, `read_url`, `browse_site`                         | 8 steps, $0.20, 90 s each (`SPECIALIST_LIMITS`)                   |
| Browser agent (`lib/browse.ts`)                       | Loop on screenshots                       | Haiku                                                                        | click, type, press, scroll, wait                                                 | `done`, `give_up`, or 8 steps under the web specialist (15 alone) |
| Explain pipeline (`lib/explainer.ts`)                 | Orchestrator with 3 subagents (Agent SDK) | researcher Haiku, writer and editor Sonnet; `pnpm explain` runs all on Haiku | knowledge tools for the researcher                                               | 24 turns, at most 2 revisions                                     |
| Research chain (`lib/research.ts`)                    | Fixed 4-step chain                        | small plans, session model writes                                            | none, the code reads the sources                                                 | the 4 steps                                                       |
| Intake and voice (`lib/intake.ts`, `lib/voice.ts`)    | One structured call                       | Haiku                                                                        | none                                                                             | one call; voice asks at most 2 questions                          |
| Classify and extract (`lib/extract.ts`)               | Structured call with retries              | Haiku                                                                        | none                                                                             | a valid record, or 3 attempts                                     |
| Document approval (`inngest/document-approval.ts`)    | Event-driven workflow                     | Haiku, through classify and extract                                          | none                                                                             | filed, rejected, or expired after 3 days                          |
| Reminders, watch (`inngest/reminders.ts`, `watch.ts`) | Scheduled workflows                       | none                                                                         | none                                                                             | one pass, at 9:00 daily and hourly                                |
| Golden-set judge (`lib/eval.ts`)                      | One structured call per case              | Haiku                                                                        | none                                                                             | one score; the answer gets 6 rounds                               |

**Why these patterns.** The chat answers one person in one thread, so one agent with a small
toolset is enough. A second agent would add hand-offs without adding knowledge. The analyst's
questions need both documents and the web, which take different tools and budgets, so each
specialist runs its own loop and returns only findings. The analyst's context stays short,
and a runaway web search can't spend the analyst's budget. Documents wait days for a person,
and no request lives that long, so the workflow engine holds that state and resumes after a
crash or a deploy. Intake, voice and extraction have one fixed output shape, so they are
single calls against a Zod schema, not agents.

## The data in 5 lines

1. **Postgres with pgvector holds everything** (`lib/schema.ts`): `requests`, `notes`,
   `memories`, `rate_limits`, `chunks`, `reports`, `recordings`, `documents`, `inbox`,
   `notifications`, `traces` and `prompts`. Tests and local runs use PGlite (`lib/db.ts`).
2. **One database**, because every table is small and joins on request ids. A second store
   would add a second failure for no gain at this size.
3. **The browser keeps conversations** in localStorage (`lib/conversations.ts`). The server
   keeps only memories, short facts per visitor cookie.
4. **The inbox keeps an upload's bytes,** filed or not, until an admin deletes the row. A recording keeps only its frame
   notes and timeline; its file is deleted after processing, and its audio is never read.
5. **Traces hold no prompt or reply text**, only tenant, name, model, tokens, dollars,
   milliseconds and errors.

## Two flows

**A chat message** (`app/api/chat/route.ts`):

1. **Limits:** two windows per visitor cookie, or IP without one: 20 requests an hour
   (`RATE_LIMIT_PER_HOUR`) and, for chat only, 20 in 5 minutes (`CHAT_BURST`). Both are counted in
   `rate_limits` (`lib/rate-limit.ts`). Over either, a 429 before any model call.
2. **Memory:** the visitor cookie names the person. Their 30 newest facts from `memories`
   become a memory note (`lib/memory.ts`).
3. **Context:** if the conversation passes `CONTEXT_BUDGET`, Haiku summarizes the older turns.
   If the summary fails, the newest turns that fit are sent.
4. **Prompt:** `promptOf` picks this tenant's version of the system prompt by a hash of the
   tenant and the versions' traffic shares (`lib/prompts.ts`). It is the first system
   message, cached. The memory note and summary are a second system message.
5. **Answer:** the model streams, calling knowledge tools for up to 8 rounds. Every call is
   written to `traces` (`lib/tracing.ts`).
6. **After:** once the reply has gone out, Haiku extracts new facts from the turn into
   `memories`, for the next conversation.

**A document** through the admin inbox:

1. **Upload:** up to 10 files of 10 MB are saved in `inbox`, and one `document/received`
   event per file goes to Inngest (`lib/inbox-actions.ts`).
2. **Classify, then extract:** each is a step on Haiku. Extraction retries up to 3 times with
   the validation error, and scores each field (`lib/extract.ts`).
3. **Doubtful fields:** any field under 0.7 confidence (`THRESHOLD`) sends the document to
   review. Reviewers get a notification, and the run waits for `document/reviewed` up to 3
   days (`REVIEW_TIMEOUT`). Approve, with corrections, files it. Reject or no answer
   (expired) does not, and the uploader is told why.
4. **File:** with no doubtful field, or after approval, it becomes a request for the right
   team. The record is attached and the uploader notified.

`POST /api/documents` and the new-request page run the same classify and extract in the
request. They file at once and mark the doubtful fields on the request instead of waiting.

## The technology

| Need              | Choice                         | Reason                                                                                                                                                    |
| ----------------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App and API       | Next.js on Vercel              | one codebase for pages, routes and Server Actions, previews per PR                                                                                        |
| Models            | Anthropic through the AI SDK   | one provider, routed by task (`lib/routing.ts`, [`docs/routing.md`](routing.md)); Haiku at $0.10 and $0.50 per million tokens, Sonnet at $2 and $10       |
| Durable workflows | Inngest                        | waits of days and resumable steps without our own queue                                                                                                   |
| Data and vectors  | Postgres with pgvector (Neon)  | one store for rows and embeddings                                                                                                                         |
| Embeddings        | Voyage `voyage-3.5`, optional  | word search works without a key (`lib/embeddings.ts`)                                                                                                     |
| Web search        | Brave, optional                | `web_search` is left out without a key                                                                                                                    |
| Browser, video    | Playwright with Chrome, ffmpeg | local tools, no hosted service                                                                                                                            |
| Analytics         | PostHog, optional              | events only, by id                                                                                                                                        |
| Agent frameworks  | none by default                | our own loop and the AI SDK; the Claude Agent SDK on the explainer; LangGraph.js for the first agent that pauses for a person (D15, `docs/frameworks.md`) |

**Costs measured in the PRs:** a chat message on Haiku costs about $0.0002. A golden-set run
of 2 prompt versions cost $0.0389 for 137 calls.

## Tradeoffs

- **One agent for chat over specialists**, because one thread needs no hand-offs, at the price
  of a toolset that must stay small.
- **Specialists for investigations over one big agent**, because each keeps its own budget and
  context, at the price of more calls and a log to read.
- **Inngest over a queue in Postgres**, because waits and retries come built in, at the price
  of a second service that must be up.
- **Haiku by default over Sonnet**, because most calls are short and structured, at the price
  of weaker writing where Sonnet is not chosen. Measured with `pnpm routes`: chat 0.91,
  extraction 1.00, triage 0.96 on Haiku, at $0.0001 to $0.0008 a case (D16,
  [`docs/routing.md`](routing.md)).
- **One Postgres over a separate vector store**, because the data is small, at the price of
  scaling both together.
- **Our own loops over an agent framework**, because on the same agent LangGraph.js, the
  Claude Agent SDK and the OpenAI Agents SDK all wrote sourced reports for $0.0021 to $0.0040
  and 11 to 17 s a run, so none paid for the code it brings. LangGraph.js is kept for an
  agent that must pause for a person and resume, since its checkpoints live in our Postgres
  (D15, [`docs/frameworks.md`](frameworks.md)).
- **Prompts in the database over prompts in code**, because a version changes without a
  deploy, at the price of a query per chat (`promptOf`).

## Reliability as built

- **Limits:** the rate limits above on `/api/chat`, `/api/intake`, `/api/voice`,
  `/api/generate` and `/api/documents`. Size caps: a chat message 4,000 characters, 10 MB per
  document, 50 MB per recording, 512 KB per fetched page.
- **Step limits:** 8 rounds for chat, and steps, dollars and seconds for each agent
  (`lib/agent.ts`).
- **Retries:** the web app's model calls go through the AI SDK, which retries a failed call
  twice. The terminal's own Anthropic client retries 3 times (`MAX_RETRIES`,
  `lib/providers.ts`). Extraction retries 3
  times with feedback. The approval workflow retries each step 3 times, then `onFailure`
  marks the row failed.
- **Model fallback chain:** each task's routes form a chain (`chain` in `lib/routing.ts`):
  a call that fails with a retryable error (408, 429, 5xx, an overload, a lost connection)
  before its stream starts goes to the next model, with the same params. Today every
  route is Haiku alone, by choice, so there is no second model yet; adding one is a line
  in the table or `ROUTES`. When no model answers, the chat shows "WorkBot cannot reach
  its model right now. Try again in a minute." and a Retry button. `OUTAGE` rehearses it
  ([`docs/routing.md`](routing.md)).
- **Fallbacks:** a failed summary falls back to the turns that fit. `browse_site` retries once,
  then reads the page as text. Search falls back to words without Voyage.
- **Guards:** `assertPublic` refuses private addresses on every fetch and redirect
  (`lib/tools/web.ts`). `recordTrace` never throws into a call. Memory extraction never
  breaks the chat.
- **Watching:** an hourly `watch` alerts `operations` when over 10% of at least 10 calls failed
  in the last hour, or the day's spend passes `ALERT_DAILY_DOLLARS` ($5).

## Reliability as missing

**What happens when a service is down.** Anthropic and Postgres have no fallback; Inngest
has a partial one; Voyage and Brave degrade:

- **Anthropic:** every answer, extraction and agent fails. The chat shows its one sentence
  and Retry, and a workflow step retries, then fails.
- **Postgres:** everything fails, including the rate limit, so no request is served.
- **Inngest:** inbox uploads are marked failed with a message to try again. A waiting review
  resumes when the engine is back.
- **Voyage:** search uses words. **Brave:** the web specialist reads given URLs only.

**Proposed backlog items:**

- **A second model in the chain:** every task runs on Haiku alone (D16), so a Haiku outage
  reaches the person. A second route behind it (Sonnet, or another provider) would answer
  instead, at its price.
- **A circuit breaker:** the fallback is per call, so a turn of 3 steps pays for the failed
  call 3 times. Remember the failure for a minute instead. (The chat once skipped a failed
  model for 60 seconds; the chain replaced that.)
- **Hedging and timeouts:** no call is sent to 2 models at once, and no call has its own
  timeout (`abortSignal`).
- **A response cache:** reuse answers to repeated customer questions.
- **A shared rate limit beyond the visitor cookie:** a new cookie today gets a new hourly
  budget. Limit by IP and account as well.
- **Transcripts of recordings:** a speech-to-text service for the audio track.
- **Sign-in:** the admin area (`/admin`) has no sign-in today, so anyone who opens it can
  approve or reject a document, and reviewers are not identified.
- **The 5-minute limit's message:** its 429 says "this hour's limit"
  (`TOO_MANY_REQUESTS`, `lib/rate-limit.ts`).
