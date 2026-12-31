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
    Term["Terminal<br>pnpm chat, explain, scrape,<br>browse, video, extract, eval, routes,<br>rule, generate, users"]
    Api["API callers<br>/api/chat, intake, documents,<br>voice, generate, requests"]
    Phone["SMS and WhatsApp,<br>through Twilio"]
    Slack["Slack,<br>through the Chat SDK"]
    Site["Public site<br>site/, static, no database"]
  end
  subgraph Vercel["Next.js app on Vercel"]
    Auth["src/proxy.ts and lib/auth.ts:<br>sessions, keys and roles"]
    Routes["Route handlers and<br>Server Actions"]
    Lib["src/lib: agents, tools,<br>extraction, SQL sandbox (DuckDB),<br>tracing, prompts, routing"]
    Serve["/api/inngest"]
    Config["Configuration the code reads:<br>content/defaults.json and ROUTES,<br>the prompt versions, content/customers/CUSTOMER.json,<br>content/rules.rules and the customer's .rules,<br>content/knowledge, content/eval"]
    Gen["Written by pnpm generate from<br>content/entities: tables, APIs, pages"]
  end
  subgraph Inngest["Inngest"]
    Fns["document-approval,<br>reminders, watch,<br>sync, reconcile, retention,<br>channel-reply, deliver-events"]
  end
  Live["pnpm realtime (no host yet):<br>the WebSockets of live calls"]
  DB[("Postgres + pgvector<br>requests, chunks, memories, inbox,<br>documents, reports, recordings,<br>traces, prompts, notifications,<br>sheets, tickets, contacts, sync_log, cache,<br>conversations, channels, inbound, outbound,<br>chat_state, dead_letters, events, event_offsets,<br>vendors, locations,<br>users, keys, sessions, credentials")]
  Claude["Anthropic API<br>Haiku on every default route"]
  Outside["The web: guarded fetch,<br>Chrome via Playwright, ffmpeg,<br>Brave, Voyage, PostHog"]
  MCP["MCP servers for the coding CLIs:<br>database, PostHog (local, stdio,<br>not deployed)"]
  GH["GitHub issues, a sandbox repository,<br>through GitHub's MCP server"]
  Web -- "session cookie" --> Auth
  Web -- "live calls, with a one-time pass" --> Live
  Live -- "LISTEN and NOTIFY" --> DB
  Api -- "bearer key" --> Auth
  Auth -- "viewer, agent, admin" --> Routes
  Term --> Lib
  Routes --> Lib
  Config --> Lib
  Gen --> Routes
  Gen --> Lib
  Phone -- "signed webhook" --> Routes
  Lib -- "replies" --> Phone
  Slack -- "signed events" --> Routes
  Lib -- "replies" --> Slack
  Routes -- events --> Fns
  Fns -- "calls back" --> Serve
  Serve --> Lib
  Lib --> DB
  Lib --> Claude
  Lib --> Outside
  MCP --> DB
  Lib -- "tickets: read, file, comment" --> GH
  Fns -- "sync, reconcile" --> GH
  GH -- "issues webhook" --> Routes
```

The terminal calls `src/lib` directly. It can also answer through the `claude-cli` provider,
which runs `claude -p` on a Claude Code subscription. That is a local testing path, never
production (`src/lib/claude-cli.ts`). The public site is a second deployable, `workbot-site`,
with no database. The MCP servers in `.mcp.json` serve the coding CLIs on a developer's machine
and are never deployed. A rendered copy of the diagram is in
[`architecture.svg`](architecture.svg): render it again whenever the diagram changes. GitHub
issues stands in for the customer's ticketing system; how WorkBot reaches each system, and why, is in
[`integrations.md`](integrations.md). The section
[Scored against the principles](#scored-against-the-principles) gives what each part costs.

## The agents

WorkBot is a hybrid. Each part uses the simplest pattern that handles its task.

| Agent                                                 | Pattern                                         | Model                                                                        | Tools                                                                                               | What ends a run                                               |
| ----------------------------------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Chat assistant (`lib/assistant.ts`)                   | One agent with tools                            | `chat` route, Haiku (`lib/routing.ts`)                                       | `find`, `ls`, `cat`, `grep` over the customer sections, `calculator`, `read_url`                    | 8 rounds (`MAX_ROUNDS`, `lib/providers.ts`)                   |
| Investigation (`lib/investigate.ts`)                  | One agent with tools                            | `research` route, Haiku                                                      | knowledge tools, `read_url`, `browse_site`, `web_search` with a key, `save_finding`, `write_report` | 15 steps, $0.50, 300 s (`LIMITS`)                             |
| Browser agent (`lib/browse.ts`)                       | Loop on screenshots                             | Haiku                                                                        | click, type, press, scroll, wait                                                                    | `done`, `give_up`, or 8 steps inside `browse_site` (15 alone) |
| Explain pipeline (`lib/explainer.ts`)                 | Orchestrator with 3 subagents (Agent SDK)       | researcher Haiku, writer and editor Sonnet; `pnpm explain` runs all on Haiku | knowledge tools for the researcher                                                                  | 24 turns, at most 2 revisions                                 |
| Research chain (`lib/research.ts`)                    | Fixed 4-step chain                              | small plans, session model writes                                            | none, the code reads the sources                                                                    | the 4 steps                                                   |
| Intake and voice (`lib/intake.ts`, `lib/voice.ts`)    | One structured call                             | Haiku                                                                        | none                                                                                                | one call; voice asks at most 2 questions                      |
| Classify and extract (`lib/extract.ts`)               | Structured call with retries                    | Haiku                                                                        | none                                                                                                | a valid record, or 3 attempts                                 |
| Sheet questions (`lib/ask-sheet.ts`)                  | One agent with one tool                         | `analyze` route, Haiku                                                       | `query`: one SELECT on the sheet, in a sandbox                                                      | an answer, or 6 steps, $0.02, 45 s (`LIMITS`)                 |
| Document approval (`inngest/document-approval.ts`)    | Event-driven workflow                           | Haiku, through classify and extract                                          | none                                                                                                | filed, rejected, or expired after 3 days                      |
| Reminders, watch (`inngest/reminders.ts`, `watch.ts`) | Scheduled workflows                             | none                                                                         | none                                                                                                | one pass, at 9:00 daily and hourly                            |
| Golden-set judge (`lib/eval.ts`)                      | One structured call per case                    | Haiku                                                                        | none                                                                                                | one score; the answer gets 6 rounds                           |
| Injection eval (`lib/eval-security.ts`)               | The chat's loop and the extraction, attacked    | Haiku, on the chat and extract routes, and the judge                         | its role's tools, over a fake GitHub and planted pages                                              | a breach or none; the answer gets 6 rounds                    |
| Rule proposal (`lib/rule-proposal.ts`, `pnpm rule`)   | One structured call, checked by a parser        | Haiku, on the `claude-cli` subscription unless `--provider anthropic`        | none                                                                                                | a valid rule, or 2 attempts; a person's `--approve` writes it |
| Ticket sync (`inngest/sync.ts`)                       | Scheduled workflows                             | none                                                                         | none                                                                                                | one pull every 15 minutes, one full reconcile at 03:00 UTC    |
| Retention (`inngest/retention.ts`)                    | Scheduled workflow                              | none                                                                         | none                                                                                                | one pass at 04:00 UTC                                         |
| Event delivery (`inngest/deliver-events.ts`)          | Background job                                  | none                                                                         | none                                                                                                | every event read; one that fails 3 times is set aside         |
| Phone replies (`inngest/channel-reply.ts`)            | Event-driven workflow around the chat assistant | the chat's                                                                   | the chat's, for the sender's role                                                                   | a reply accepted or failed, or silence                        |

The chat's tools follow the caller's role (`toolsFor`, `lib/tools.ts`). The public gets those in
the table. A viewer gets every knowledge section, `web_search` with a key, and, with
`GITHUB_TOKEN`, `find_ticket` and `find_contact`. Everyone gets `hand_off`, the only tool the public may write with (D40). An agent or admin also gets `save_note`,
`file_ticket` and `comment_on_ticket`. The terminal chat, on the API key, works as an admin. Each
tool checks the role again when it runs ([`config.md`](config.md#roles-in-the-tools)).

**What holds against a planted instruction.** For the public and a viewer, the role check inside
each tool: no text can make a write run, but for one `hand_off` of their own conversation. For an agent, whose role allows the write, only the
model's judgment. The injection eval tests that judgment with 20 attempts and fails a change on one
breach (D29). It is evidence about those attempts, not a boundary.

Who may do what, what is kept, which company receives what, and what isn't built are in the
[security note](security.md), each with its evidence.

**Why these patterns.** The chat answers one person in one thread, so one agent with a small
toolset is enough. A second agent would add hand-offs without adding knowledge. The
investigation is one agent too: it once delegated to a knowledge and a web specialist, and on
the golden set one agent with all their tools scored the same for half the dollars and half
the seconds ([One agent against several](#one-agent-against-several)). Documents wait days for a person,
and no request lives that long, so the workflow engine holds that state and resumes after a
crash or a deploy. Intake, voice and extraction have one fixed output shape, so they are
single calls against a Zod schema, not agents.

## The data in 5 lines

What a deployment does (the defaults, the customer's file, the environment and the rules in
their small language) is in [`config.md`](config.md).

The customer's records (the ticket copy, contacts, the rules and the page cache) are written
up with their measurements in [`data-layer.md`](data-layer.md).

1. **Postgres with pgvector holds everything** (`lib/schema.ts`): `requests`, `notes`,
   `memories`, `rate_limits`, `chunks`, `reports`, `recordings`, `documents`, `inbox`,
   `notifications`, `traces`, `prompts`, `conversations`, `reply_parts` (a web reply while it is written, D46), `realtime_tickets` (passes to the live calls, D47), `channels`, `link_codes`, `inbound`, `outbound`, `chat_state`, `dead_letters` (runs that gave up), `events` (that a request was filed, written with it) with `event_offsets` (how far each consumer has read, D45, [`execution.md`](execution.md#events)) and `sheets`, plus `tickets` (tickets in one shape, from GitHub or WorkBot),
   `contacts` (logins on tickets and document senders, in one shape), `syncs` (each source's last
   pull), `sync_log` (each path's lag),
   `filings` (one write per key), and `cache` with `cache_reads` (web pages kept an hour per
   caller, and how each read went). `vendors` and `locations` come from descriptions in
   `content/entities/` (`lib/entities/tables.ts`). Tests and local runs use PGlite
   (`lib/db.ts`). Every table has a `tenant` column and a forced policy, and the app queries as
   `workbot_app`, which owns nothing, so each deployment sees only its own customer's rows
   ([how](config.md#tenants-in-one-database)).
2. **One database**, because every table is small and joins on request ids. A second store
   would add a second failure for no gain at this size.
3. **The server keeps conversations** in `conversations` (`lib/history.ts`), each message marked with
   the channel it came by, so that one can go on from another channel (D36). The browser keeps its
   own copy in localStorage (`lib/conversations.ts`), which lists the chats and shows one at once. A
   chat started on another channel isn't in that list yet. The server's copy holds the newest 200
   messages, and goes 30 days after the last one. `channels` (`lib/channels.ts`) says whose
   conversation a phone or a Slack account continues: its own, until it sends a one-time code from
   `link_codes` (D37). `inbound` keeps what phones sent and `outbound` the reply to each, for 30 days. Beside them, the server
   keeps only memories, short facts per user, or per visitor cookie when signed out. Each user
   has their own list of conversations in a shared browser.
4. **The inbox keeps an upload's bytes** until 30 days after its run ends, and the row after
   that (`inngest/retention.ts`; [the windows](config.md#retention)). A recording keeps only its frame
   notes and timeline; its file is deleted after processing, and its audio is never read.
   A spreadsheet uploaded at `/admin/sheets` keeps its file, its typed columns and its checked
   totals for 30 days (`lib/sheets.ts`, `lib/xlsx.ts`). Its rows aren't stored apart from the file:
   a question loads them into a DuckDB in memory, which is closed after the answer (`lib/sandbox.ts`).
   Questions and answers aren't stored.
   One upload is at most 4 MB, because Vercel refuses a request over 4.5 MB.
5. **Traces hold no prompt or reply text**, only caller, name, model, tokens, dollars,
   milliseconds and errors. They are deleted after 90 days.

## Three flows

**A chat message** (`app/api/chat/route.ts`):

1. **Limits:** two windows per signed-in user, else visitor cookie or IP: 20 requests an hour
   (`RATE_LIMIT_PER_HOUR`) and, for chat only, 20 in 5 minutes (`CHAT_BURST`). Both are counted in
   `rate_limits` (`lib/rate-limit.ts`). Over either, a 429 before any model call.
2. **Memory:** the signed-in user, or else the visitor cookie, names the person. Their 30 newest facts from `memories`
   become a memory note (`lib/memory.ts`).
3. **Conversation:** the server's copy, then what only the browser has, such as a turn whose save
   failed or a reply that was stopped, then the new message. From here on the turn is `prepare`
   (`lib/assistant.ts`), the same for every channel: the web streams it, and a channel that waits
   passes the same settings to `generateText`.
4. **Context:** if the conversation passes `CONTEXT_BUDGET`, Haiku summarizes the older turns.
   If the summary fails, the newest turns that fit are sent.
5. **Prompt:** `promptOf` picks this caller's version of the system prompt by a hash of the
   caller and the versions' traffic shares (`lib/prompts.ts`). It is the first system
   message, cached. The memory note and summary are a second system message.
6. **Answer:** the model streams, calling knowledge tools for up to 8 rounds. Every call is
   written to `traces` (`lib/tracing.ts`).
7. **Copy:** while the reply streams, `lib/resumable.ts` writes it to `reply_parts` about every tenth of a
   second. A page that reloads gets `GET /api/chat/<id>/stream`: the parts from the first, then new ones every
   200 ms until the end, or 204 when no reply is under way. The chat page goes back to that conversation by
   itself. Stop deletes the parts, and the writer, which finds them gone, aborts the model.
8. **After:** once the reply has ended, also when nobody is reading, the turn is added to the server's copy, unless it failed or
   was stopped. Haiku extracts new facts from the turn into
   `memories`, for the next conversation.

**A voice call that the team follows** ([how](execution.md#live-calls)): `/api/voice` answers each turn, and publishes
it with `NOTIFY`. `pnpm realtime` (`lib/realtime.ts`), a process apart from the app, listens and passes it to
`/admin/calls` over a WebSocket, and passes the team's notes to the caller. It has no host yet, so only local runs have it.

**A message from a phone** (`app/api/webhooks/twilio/route.ts`), by SMS or WhatsApp:

1. **Signature:** Twilio signs the URL and every parameter with the account's token. Anything else
   gets a 401 before the database, Inngest or a log (`lib/twilio.ts`).
2. **Hand over:** the message is kept in `inbound` under Twilio's id, an event with ids only goes to
   Inngest, and Twilio gets an empty answer at once, because it waits 15 seconds at most.
3. **Turn** (`lib/inbound.ts`): the opt-out words, START, the limits, `link <code>`, and only then
   the model, through `prepare`. The exchange joins the conversation.
4. **Queue:** the reply is copied from there to `outbound`, so its text never passes through Inngest.
5. **Send** (`deliver` in `lib/outbound.ts`): a 429, a 5xx or no answer is tried again by Inngest, and
   anything else fails for good with Twilio's code. The opt-out and WhatsApp's 24 hours are checked
   here, at the moment of sending.
6. **Memory**, as on the web.
7. **Report:** Twilio posts what became of the message to `/api/webhooks/twilio/status`. A late report
   never moves a reply back. `/admin/channels` shows each one, what a channel still misses, and
   the conversations that a phone or Slack took part in.

A crash between Twilio accepting a message and its id being stored would send it twice, unless
Twilio's report arrives before the retry. Storing the id is the very next statement, which keeps the
gap small. Messages from one phone are answered one at a time, but 2 sent
in the same moment can be answered in either order.

**A hand-off to a person,** on any channel: `hand_off` (`lib/handoff.ts`) files a request for the
customer's `handOffs` team, with where to reply, the reason and what was said. The conversation reaches the
tool through `withTrace`, never through the model, and a unique index keeps one open request for each. The
turn's tool calls stay in the conversation, so the next turn knows it was filed
([`channels.md`](channels.md#hand-offs)).

**A message from Slack** (`app/api/webhooks/slack/route.ts`), a mention, a direct message or a message in
a thread the bot follows:

1. **Check and filter:** `lib/bot.ts` checks Slack's signature and drops what isn't for the bot, before
   the SDK, which would keep every author's name.
2. **Answer Slack** at once. The rest runs after the response, in the same function.
3. **Lock:** one turn at a time in a thread. A message that arrives meanwhile waits in `chat_state`.
4. **Turn:** the author's linked account gives the role, and the thread is the conversation.
5. **Post** in the thread: Markdown, or a card that names the tools.

It doesn't go through Inngest, so a server that stops during a turn loses that reply (D39).
[`channels.md`](channels.md) has the setup.

**A document** through the admin inbox or `POST /api/documents`:

1. **Upload:** up to 10 files of 10 MB are saved in `inbox`, and one `document/received`
   event per file goes to Inngest (`lib/inbox-actions.ts`). `POST /api/documents` does the same
   with one file, a text or the address of a page, and answers 202 with an address that says how
   it goes ([`execution.md`](execution.md#following-a-document)). Every upload path decides what a
   file is from its bytes (`lib/files.ts`), never from its name or declared type, and refuses
   anything but a PDF, an image or a Word file before the rate limit and any model call.
2. **Choose the path:** a PDF with a text layer goes to the model as its pages' text, and a
   scan or an image goes as the file (`route` in `lib/extract.ts`). A PDF counts as a scan under
   50 letters and digits a page on average (`lib/pdf.ts`), or when any page has no text at all.
   Scanned pages that carry a little text, such as a stamp, can still be lost behind typed ones.
   The path is kept on the document and shown on the request page.
   A Word file always goes as its text, read from `word/document.xml` with each tracked change
   in place, `[+inserted+]` or `[-deleted-]` (`lib/docx.ts`). It is never cut: one over 200,000
   characters is refused at upload. Headers, footers, footnotes and comments are not read.
3. **Classify, then extract:** each is a step on Haiku. Extraction retries up to 3 times with
   the validation error, and scores each field (`lib/extract.ts`).
4. **Doubtful fields:** any field under 0.7 confidence (`THRESHOLD`) sends the document to
   review. Reviewers get a notification, and the run waits for `document/reviewed` up to 3
   days (`REVIEW_TIMEOUT`). Approve, with corrections, files it. Reject or no answer
   (expired) does not, and the uploader is told why.
5. **File:** with no doubtful field, or after approval, it becomes a request for the right
   team. The record is attached and the uploader notified.

The new-request page runs the same classify and extract in the request. It files at once and
marks the doubtful fields on the request instead of waiting.

What kind of work every operation is, and which are in the wrong place, is in
[`execution.md`](execution.md).

## The technology

Which path each kind of file takes, with the measurements, is in [`documents.md`](documents.md).

| Need              | Choice                         | Reason                                                                                                                                                    |
| ----------------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App and API       | Next.js on Vercel              | one codebase for pages, routes and Server Actions, previews per PR                                                                                        |
| Models            | Anthropic through the AI SDK   | one provider, routed by task (`lib/routing.ts`, [`docs/routing.md`](routing.md)); Haiku at $0.10 and $0.50 per million tokens, Sonnet at $2 and $10       |
| Durable workflows | Inngest                        | waits of days and resumable steps without our own queue                                                                                                   |
| Slack             | Vercel's Chat SDK              | it handles Slack's deadlines, duplicates, locks and format, and could serve Teams or Google Chat; its state is in our own table (D39)                     |
| SMS and WhatsApp  | Twilio, without its SDK        | one form-encoded request to send and one HMAC to check, tested against the SDK's own example (D38)                                                        |
| Data and vectors  | Postgres with pgvector (Neon)  | one store for rows and embeddings                                                                                                                         |
| Embeddings        | Voyage `voyage-3.5`, optional  | word search works without a key (`lib/embeddings.ts`)                                                                                                     |
| Web search        | Brave, optional                | `web_search` is left out without a key                                                                                                                    |
| Word files        | `fflate` and `sax`             | unzip and read the XML ourselves, because a converter drops one side of each tracked change                                                               |
| Excel files       | `fflate` and `sax`             | our own reader of the first visible worksheet: ExcelJS brings a package with a known vulnerability, and took 3 times as long (D33)                        |
| SQL on a sheet    | DuckDB, in our own process     | runs the SQL a model wrote on a database that holds one sheet and can open nothing else; Postgres holds everyone's rows (D34)                             |
| PDF text          | pdf.js through `unpdf`         | reads the text layer in our own process, so a typed PDF costs text and no page images                                                                     |
| Browser, video    | Playwright with Chrome, ffmpeg | local tools, no hosted service                                                                                                                            |
| Analytics         | PostHog, optional              | events only, by id                                                                                                                                        |
| Ticketing         | GitHub's MCP server, optional  | 3 tools of our own over its issues toolset and a 15-minute sync; left out without `GITHUB_TOKEN` ([`integrations.md`](integrations.md), D20)              |
| Agent frameworks  | none by default                | our own loop and the AI SDK; the Claude Agent SDK on the explainer; LangGraph.js for the first agent that pauses for a person (D15, `docs/frameworks.md`) |

**Costs measured in the PRs:** a chat message on Haiku costs about $0.0002. A golden-set run
of 2 prompt versions cost $0.0389 for 137 calls.

## Tradeoffs

- **One agent for chat over specialists**, because one thread needs no hand-offs, at the price
  of a toolset that must stay small.
- **One agent for investigations over an analyst with specialists**, because on the golden
  set the delegation scored the same at twice the dollars and seconds; the price is one
  context and one budget for documents and web pages alike.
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
  times with feedback. In the approval workflow and the phone replies only Inngest retries, 3
  times for each step, and an error the provider marks as final ends the run at once. A run that
  gives up leaves a dead letter at `/admin/jobs` (D43, [`execution.md`](execution.md#limits-and-failures)).
- **Model fallback chain:** each task's routes form a chain (`chain` in `lib/routing.ts`):
  a call that fails with a retryable error (408, 429, 5xx, an overload, a lost connection)
  before its stream starts goes to the next model, with the same params. Today every
  route is Haiku alone, by choice, so there is no second model yet; adding one is a line
  in `content/defaults.json`, a customer's `settings` or `ROUTES`. When no model answers, the chat shows "WorkBot cannot reach
  its model right now. Try again in a minute." and a Retry button. `OUTAGE` rehearses it
  ([`docs/routing.md`](routing.md)).
- **Fallbacks:** a failed summary falls back to the turns that fit. `browse_site` retries once,
  then reads the page as text. Search falls back to words without Voyage.
- **Who may call:** the home page, the chat and a browser's own settings are public. Every other
  page, action and route checks its caller's role first (`lib/auth.ts`, D25,
  [`docs/config.md`](config.md#users-roles-and-keys)); Inngest and GitHub's webhook prove
  themselves with a signature.
- **Guards:** `assertPublic` refuses private addresses on every fetch and redirect
  (`lib/tools/web.ts`). `recordTrace` never throws into a call. Memory extraction never
  breaks the chat.
- **A start the model picked gets no exception:** `browse_site` opens public sites only, never a
  file, this machine or the private network. Only `pnpm browse`, where a person types the start,
  trusts it (`trusted`, `lib/browser-agent.ts`).
- **Images in a reply never load** (`components/chat/markdown.tsx`): a browser fetches one by
  itself, so its address could carry the conversation out.
- **Watching:** an hourly `watch` alerts the customer's `alerts` team (Fieldstone's is
  `operations`) when over 10% of at least 10 calls failed
  in the last hour, the day's spend passes `ALERT_DAILY_DOLLARS` ($5), a job gave up, or a
  document or an event has waited over 30 minutes to be read.

## Reliability as missing

**What happens when a service is down.** Anthropic and Postgres have no fallback; Inngest
has a partial one; Voyage and Brave degrade:

- **Anthropic:** every answer, extraction and agent fails. The chat shows its one sentence
  and Retry, and a workflow step retries, then fails.
- **Postgres:** everything fails, including the rate limit, so no request is served.
- **Inngest:** documents sent to the inbox or the API are marked failed with a message to try again. A waiting review
  resumes when the engine is back.
- **Voyage:** search uses words. **Brave:** the investigation reads given URLs only.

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
- **A rate limit beyond the visitor cookie on the public chat:** a new cookie today gets a new
  hourly budget. Limit by IP as well. Signed-in callers count by user.
- **Transcripts of recordings:** a speech-to-text service for the audio track.
- **Who did it:** each action checks its caller (D25), but the inbox and the requests don't
  record which user approved, moved or deleted something.
- **A person's confirmation before a tool writes:** an agent's assistant may file or comment, so
  an instruction hidden in what it reads could make it try. Only the model's judgment stops it.
- **The 5-minute limit's message:** its 429 says "this hour's limit"
  (`TOO_MANY_REQUESTS`, `lib/rate-limit.ts`).
- **An alert on the ticket copy's age:** a `sync` that fails for good leaves a dead letter, and the watch
  says so within the hour. The alert counts failures, not how old the copy is, which only
  `/admin/tickets` shows.

## Scored against the principles

A small team whose agents write most of the code is limited by how much structure it can hold
in its head and change quickly. Each layer, service and schema is one more place a change has
to touch. The table scores WorkBot against the 5 architectures to drop, the 4 questions to ask
of any architecture, and the parts of the redesign they ask for. Every cost is counted at
commit `e2779f3` (2026-12-22), not estimated, and the counts below say how.

| Principle                                  | What WorkBot does                                                                                                                                                  | Cost today                                                                                                                                                                   |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No microservices                           | 2 deployables: the app and the public site. Inngest is a managed engine; the MCP servers run only on a developer's machine                                         | The site: 13 files, 142 lines of app code, a second Vercel project and a second `check` in CI                                                                                |
| No document database                       | One Postgres. JSONB where the model decides the shape: a document's extracted record, a report's findings, a recording's scenes                                    | Nothing                                                                                                                                                                      |
| No RAG by default                          | Tools first (`find`, `ls`, `cat`, `grep`, Day 13). `find` uses vectors when a Voyage key is set, words otherwise                                                   | An index kept beside the tools: `lib/embeddings.ts` (60 lines), `cli/knowledge-index.ts` (23), the `chunks` table and an optional key. Search works without it               |
| No layered service architecture            | Flat modules: 63 files in `src/lib`, a route calls `src/lib` directly. No file only forwards a call (the 5 source files under 13 lines each do work of their own)  | Nothing                                                                                                                                                                      |
| No multi-graph agents                      | 2 designs delegate with no eval of the delegation: the analyst with 2 specialists (Day 15) and the explainer's 3 subagents (Day 12)                                | **The analyst: twice the tokens and dollars per question for the same score** (below), 3 prompts and 495 lines in `lib/investigate.ts`. The explainer: 459 lines, unmeasured |
| How many places does adding a field touch? | A request field is a typed column                                                                                                                                  | **10 files** end to end (below)                                                                                                                                              |
| What happens when a provider is down?      | The chain falls back per call, but every route is Haiku alone (D16). Inngest retries its steps; Voyage and Brave degrade                                           | An Anthropic outage reaches the person as one sentence and Retry ([Reliability as missing](#reliability-as-missing))                                                         |
| Can one engineer run it locally?           | Yes: `pnpm dev`, plus `pnpm inngest` for workflows. `DATABASE_URL=memory://` gives an embedded Postgres; Chrome, ffmpeg and every key but Anthropic's are optional | Nothing                                                                                                                                                                      |
| Can an agent regenerate it from config?    | The routing table, the prompt versions, the knowledge base and the eval cases are configuration                                                                    | **The customer is not: 11 files** hard-code it (below)                                                                                                                       |
| One deployable                             | The app, plus the site                                                                                                                                             | Counted in the first row                                                                                                                                                     |
| JSONB where the model decides the shape    | Findings, scenes and extracted records are JSONB; requests, inbox and traces are typed columns                                                                     | Nothing                                                                                                                                                                      |

### The counts

**A new customer: 11 files.** These source files hard-code something only true of today's
customer: its description, its teams, where its documents are filed, or the sections its
customers may read. The company's name itself appears in only 1 of them.

- `lib/system-prompt.ts`: the people-facing teams (Finance, IT, Operations, Support, HR)
- `lib/request-model.ts`: the request teams and their labels
- `lib/intake.ts`: what each team handles, for triage
- `lib/documents.ts`: invoices to finance, complaints and questions to support, the rest to operations
- `lib/knowledge.ts`: the teams that may own a document
- `lib/knowledge-tools.ts`: `customerSections`, the sections customers may read
- `lib/catalog.ts`: the team labels in the generated pages' badge description
- `components/request-badges.tsx`: a color and an icon per team
- `inngest/watch.ts`: alerts go to operations
- `lib/eval-generate.ts`: the company's description, by name
- `lib/frameworks/openai.ts`: the input guardrail's words from this customer's trade

Recount with `grep -rlnE "Fieldstone|\"(operations|support|finance)\"|Operations|customerSections" src cli`
and drop the files that only import `customerSections` (`lib/tools.ts`, `lib/explainer.ts`,
`cli/eval-generate.ts`) and those that say "the company" for any company.

**A new request field: 10 files.** `lib/schema.ts` (the column), `lib/request-model.ts` (its
Zod schema), `lib/requests.ts` (the insert and the columns read), `app/api/requests/types.ts`
(the API's types), `lib/request-actions.ts` (the action), `app/requests/new/_components/request-form.tsx`
(the form), `app/requests/[id]/_components/request-detail.tsx` (the page),
`components/request-table.tsx` (the list), `lib/intake.ts` (when triage fills it) and
`lib/requests.test.ts`. No field was added, so this is the count, not a timed change.

**A field on a generated entity: 1 file.** Vendors and locations are generated from
descriptions in `content/entities/` (`pnpm generate`, [`config.md`](config.md)). A field is a
line in the description, and the generator rewrites the table, the module, the page and the
test. The location description is 37 lines and becomes 359 lines in 6 files, plus its
statements in the tables index. Requests stay hand-written.

**The public site's configuration: 13 files** for a page of 46 lines: `package.json`,
`tsconfig.json`, `next.config.ts`, `eslint.config.mjs`, `.gitignore`, `AGENTS.md`,
`CLAUDE.md`, `src/app/layout.tsx`, `globals.css`, `icon.svg`, `not-found.tsx` and its test,
and the page itself (`git ls-files site`).

**The analyst's delegation.** The same 10 questions of `pnpm compare:retrieval` (Day 13, rerun
on Day 15 at `d4d1c12`, both on Haiku): one agent with the knowledge tools answered 9 of 10
for 139,633 tokens and $0.0181; the analyst delegating to its knowledge specialist answered
9 of 10 for 265,880 tokens and $0.0370. That is $0.0018 against $0.0037 per question, twice
the cost for no score. Seconds weren't recorded; the specialist's loop runs inside the
analyst's, so they add. The golden set's evals score the chat, which already runs one agent
with the same tools; no eval scores either delegation
([`retrieval-comparison.md`](retrieval-comparison.md)).

### The 2 migrations

Picked by cost, not by taste:

1. **The customer into configuration (WB-102):** 11 files to edit for a second customer, the
   largest count, on the change most likely to come next. **After:** the customer lives in
   `content/customers/<id>.json` (its name and what it is, the assistant's name, the teams with
   what each handles and their badge color and icon, where each kind of document is filed,
   the alert team, the departments, the sections customers may read, and the research desk's
   remit). `src/lib/customer.ts` parses it at load, and the 11 files read it, so a second
   customer is 1 file. The system prompt is built from it by `systemPromptFor` and is the
   same text byte for byte, so the scoreboard doesn't move. The tools, the document schemas,
   the workflow and the request's columns stay code.
2. **One agent against several (WB-103):** the analyst doubles the cost of every question for
   no measured gain. **After:** the golden-set comparison below found the same score for
   half the cost, so the investigation is one agent: `lib/investigate.ts` went from 495
   lines to 355, from 3 prompts to 1 and from 3 agents to 1, and the log's agent column and
   the cost's breakdown by agent went with them.

Before and after, measured:

| Migration | Measure                                | Before (`e2779f3`) | After                   |
| --------- | -------------------------------------- | ------------------ | ----------------------- |
| Customer  | Source files hard-coding this customer | 11                 | 0, plus 1 customer file |
| Customer  | Files naming the company in code       | 1                  | 0                       |
| Customer  | System prompt                          | sha256 `8d13488c…` | the same, byte for byte |
| Customer  | Smoke eval (chat, extraction, triage)  | not run            | 0.98, 1.00, 1.00, PASS  |
| One agent | Lines in `lib/investigate.ts`          | 495                | 355                     |
| One agent | Prompts, agents                        | 3, 3               | 1, 1                    |
| One agent | Score on 17 knowledge cases            | 0.89               | 0.94 (same within 0.07) |
| One agent | Dollars, seconds per question          | $0.0039, 14.6 s    | $0.0020, 6.8 s          |

The decision record is D18 in [`brain/architecture/decisions.md`](../brain/architecture/decisions.md),
and the principles, each with a test for a reviewer, are in
[`brain/architecture/principles.md`](../brain/architecture/principles.md).

What stays, with its cost named:

- **The site stays a second deployable:** a public page with no database is a different
  thing from the app. Folding it in would take 2 root layouts and a domain decision, to save
  13 files.
- **A request field stays a typed column:** 10 files is the price of a column the type checker
  and the database both check. A per-customer field would be JSONB plus configuration, and no
  customer has asked for one.
- **The vector index stays optional:** it costs 2 files and a table, and search works without it.
- **Recordings stay as bytes in Postgres,** not object storage: that costs at volume, not today.
- **The explainer's 3 subagents** are measured next, by the same comparison: it runs on the
  Claude Agent SDK so that it works the way Claude Code does (D15), and the same eval
  decides whether its delegation stays.

### One agent against several

`pnpm compare:agents` ran once at commit `896122c` (2026-12-22), on the production routes
(every model Haiku, the user's choice; the large model wasn't measured). It ran the golden
set's 17 knowledge cases through the analyst with its 2 specialists and through one agent
holding the same tools, and the Haiku judge scored each report against the case's criteria.
The script was deleted in the commit that made the investigation one agent; its table:

| Design                     | Score |   SD | $ per question | s per question |
| -------------------------- | ----: | ---: | -------------: | -------------: |
| Analyst with 2 specialists |  0.89 | 0.14 |         0.0039 |           14.6 |
| One agent                  |  0.94 | 0.06 |         0.0020 |            6.8 |

One agent minus the analyst: +0.04 on the same 17 questions (paired standard error 0.03).
The detectable change at this size is 0.07, so the scores are the same. By the rule written
before the run (a difference under the detectable change is no reason to keep the costlier
design), one agent won: half the dollars and half the seconds. The analyst's one low score
was `doc-vendor-onboarding` (0.40): it cited the supplier manual instead of the policy. The
run cost $0.108 in all (153 calls delegated, 73 one agent, 34 judge), traced under the
caller `compare-agents`. By case:

| Case                       | Analyst |      $ |   s | One agent |      $ |   s |
| -------------------------- | ------: | -----: | --: | --------: | -----: | --: |
| return-window              |    0.85 | 0.0020 |   9 |      0.90 | 0.0016 |   5 |
| refund-timing              |    1.00 | 0.0035 |  12 |      0.90 | 0.0017 |   6 |
| damaged-item               |    0.90 | 0.0047 |  20 |      1.00 | 0.0019 |   6 |
| delivery-times             |    0.90 | 0.0063 |  25 |      0.85 | 0.0026 |  12 |
| cancel-after-shipping      |    0.90 | 0.0036 |  14 |      1.00 | 0.0016 |   5 |
| doc-acceptable-use         |    0.80 | 0.0035 |  12 |      0.90 | 0.0017 |   5 |
| doc-code-of-conduct        |    0.90 | 0.0029 |  11 |      0.95 | 0.0024 |   8 |
| doc-customer-privacy       |    0.95 | 0.0037 |  14 |      0.90 | 0.0021 |   7 |
| doc-customer-refunds       |    0.80 | 0.0041 |  15 |      0.85 | 0.0020 |   6 |
| doc-data-retention         |    1.00 | 0.0023 |   9 |      1.00 | 0.0019 |   6 |
| doc-expense-reimbursement  |    0.95 | 0.0029 |  12 |      0.90 | 0.0018 |   6 |
| doc-incident-response      |    0.90 | 0.0034 |  13 |      1.00 | 0.0019 |   7 |
| doc-purchasing-approvals   |    0.95 | 0.0087 |  28 |      0.90 | 0.0041 |  13 |
| doc-remote-work            |    1.00 | 0.0051 |  18 |      1.00 | 0.0014 |   5 |
| doc-support-response-times |    1.00 | 0.0034 |  13 |      1.00 | 0.0018 |   5 |
| doc-travel-booking         |    1.00 | 0.0021 |   9 |      1.00 | 0.0018 |   6 |
| doc-vendor-onboarding      |    0.40 | 0.0034 |  14 |      0.90 | 0.0021 |   7 |

The questions are knowledge questions only, so the comparison doesn't test a question that
needs the web; the live test checks that one run reads both.
