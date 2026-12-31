# Backlog

A copy of WorkBot's Linear tickets, team `WB`, so a Claude Code session can read a
ticket by its path. Linear is the source of truth; update this file when a ticket
changes there.

Sizes: **S** is under an hour, **M** is 2 to 4 hours. Put the ticket id in a commit
subject, such as `Add the intake form (WB-6)`, to link the commit to its criteria.
Ticket ids go in commit subjects only, never in code.

| ID    | Title                                         | Size | Status |
| ----- | --------------------------------------------- | ---- | ------ |
| WB-1  | Landing page                                  | M    | Done   |
| WB-2  | Settings page with the environment and commit | S    | Done   |
| WB-3  | Health check endpoint                         | S    | Done   |
| WB-4  | 404 page, metadata, icon and robots.txt       | S    | Done   |
| WB-5  | Request data model                            | M    | Done   |
| WB-6  | Intake form                                   | M    | Done   |
| WB-7  | Request list                                  | M    | Done   |
| WB-8  | Requests API                                  | M    | Done   |
| WB-9  | Admin layout                                  | S    | Done   |
| WB-10 | Admin overview                                | S    | Done   |
| WB-11 | Move settings into admin                      | S    | Done   |
| WB-12 | Request detail page                           | S    | Done   |
| WB-13 | Change a request's status                     | S    | Done   |
| WB-14 | Filter the request list                       | M    | Done   |
| WB-15 | Company policies                              | M    | Done   |
| WB-16 | Move requests into Postgres                   | M    | Done   |
| WB-17 | Use a hosted Postgres in production           | M    | Done   |
| WB-18 | Build a database MCP server                   | M    | Done   |
| WB-19 | Track the intake funnel                       | M    | Done   |
| WB-20 | Build a PostHog MCP server                    | M    | Done   |
| WB-21 | Two SDKs behind one interface                 | S    | Done   |
| WB-22 | Write the system prompt                       | S    | Done   |
| WB-23 | A chatbot in the terminal                     | M    | Done   |
| WB-24 | Live tests on the real API                    | S    | Done   |
| WB-25 | Four tools in one registry                    | M    | Done   |
| WB-26 | The tool loop                                 | M    | Done   |
| WB-27 | A research chain with citations               | M    | Done   |
| WB-28 | Stream chat from a route                      | M    | Done   |
| WB-29 | Build the chat window                         | M    | Done   |
| WB-30 | Keep conversations in the browser             | M    | Done   |
| WB-31 | Add the console assistant                     | S    | Done   |
| WB-32 | Deploy and verify                             | S    | Done   |
| WB-33 | Define the component catalog                  | M    | Done   |
| WB-34 | Stream a page from a route                    | M    | Done   |
| WB-35 | Render the page as it streams                 | M    | Done   |
| WB-36 | Edit pages and file requests                  | S    | Done   |
| WB-37 | Know who is asking                            | S    | Done   |
| WB-38 | Extract and store memories                    | M    | Done   |
| WB-39 | View and forget memories                      | S    | Done   |
| WB-40 | Fit long conversations to a budget            | M    | Done   |
| WB-41 | Sort and search the request list              | S    | Done   |
| WB-42 | Colors and icons for priority and team        | S    | Done   |
| WB-43 | Delete requests from the admin console        | S    | Done   |
| WB-44 | Rate-limit paid routes and cap input sizes    | S    | Done   |
| WB-45 | The agent loop                                | M    | Done   |
| WB-46 | Limits on steps, cost and time                | S    | Done   |
| WB-47 | The investigation agent                       | M    | Done   |
| WB-48 | Run the agent from the terminal               | S    | Done   |
| WB-49 | Share the knowledge tools                     | S    | Done   |
| WB-50 | The intake workflow                           | M    | Done   |
| WB-51 | Agents, hooks and guardrails                  | M    | Done   |
| WB-52 | Run and test the pipeline                     | M    | Done   |
| WB-53 | Write the knowledge base                      | M    | Done   |
| WB-54 | Index and search the corpus                   | M    | Done   |
| WB-55 | Tools scoped by section                       | M    | Done   |
| WB-56 | Compare top-5 with the agent                  | M    | Done   |
| WB-57 | Extract records with a schema                 | M    | Done   |
| WB-58 | Try the scraper on real pages                 | S    | Done   |
| WB-59 | A browser kept in bounds                      | M    | Done   |
| WB-60 | The screenshot loop                           | M    | Done   |
| WB-61 | Specialists as tools                          | M    | Done   |
| WB-62 | The web specialist's fallback                 | S    | Done   |
| WB-63 | Logging and cost per agent                    | M    | Done   |
| WB-64 | File the report on the ticket                 | M    | Done   |
| WB-65 | The call as a state machine                   | S    | Done   |
| WB-66 | Speech behind 2 interfaces                    | M    | Done   |
| WB-67 | A recording, frame by frame                   | M    | Done   |
| WB-68 | Recordings on the request                     | M    | Done   |
| WB-69 | One schema per document kind                  | S    | Done   |
| WB-70 | Validate, retry and score                     | M    | Done   |
| WB-71 | Measure on 18 documents                       | M    | Done   |
| WB-72 | Documents file their own requests             | M    | Done   |

## WB-1: Landing page

WorkBot's home page, replacing the Next.js starter. (PR #3)

- [x] / shows the WorkBot name and a short description of the product
- [x] A header links to / and to /settings
- [x] The page has buttons to View settings and to the health check
- [x] Starter assets in public/ are removed

## WB-2: Settings page with the environment and commit

Shows which environment and commit this copy of WorkBot runs. (PRs #2, #8)

- [x] /settings shows the environment (production, preview or development) as a badge
- [x] /settings shows the short commit SHA, or "local" on your machine
- [x] Every page has a footer with the environment and commit, linking to /settings

## WB-3: Health check endpoint

An endpoint to check the app is up. (PR #1)

- [x] GET /api/health returns {"status": "ok", "commit": "<short sha>"}
- [x] Environment variables are read only in src/lib/env.ts and documented in .env.example
- [x] The commit falls back to "local" when VERCEL_GIT_COMMIT_SHA is unset

## WB-4: 404 page, metadata, icon and robots.txt

- [x] Unknown URLs show a WorkBot 404 page with a link home
- [x] Every page has a title ("<page> · WorkBot"), a description and Open Graph defaults
- [x] The browser tab shows the WorkBot icon instead of the Next.js one
- [x] /robots.txt allows the site and disallows /api/

## WB-5: Request data model

A request schema and an in-memory store that the form, list and API share.

- [ ] A request with a title, details, a team (operations, support or finance) and a priority (low, normal or high) passes the Zod schema, and its inferred type is exported
- [ ] createRequest trims the title and details, and rejects them when empty after trimming
- [ ] createRequest fills in the defaults: an id, a createdAt time, status "open", and priority "normal" when none is given
- [ ] listRequests returns every created request, newest first, from a list shared through globalThis

## WB-6: Intake form

A page to submit a request.

- [ ] /requests/new has a title Input, a details Textarea, and NativeSelects for team and priority
- [ ] Submitting runs a Server Action that validates with the WB-5 schema
- [ ] Invalid input shows an error under each failing field and keeps what was typed
- [ ] Valid input creates the request and redirects to /requests

## WB-7: Request list

A page listing every request.

- [ ] /requests shows a Table with each request's title, team, priority and status
- [ ] Priority and status show as badges
- [ ] With no requests, the page shows an empty state instead of an empty table
- [ ] A button opens /requests/new, and the header links to /requests

## WB-8: Requests API

The same requests over HTTP.

- [ ] GET /api/requests returns every request
- [ ] POST /api/requests creates a request, validated by the WB-5 schema
- [ ] Invalid input returns 400 with the validation issues
- [ ] Every test parses the response body through a response schema

## WB-9: Admin layout

The shell for admin pages.

- [ ] Every page under /admin shares a layout with side navigation
- [ ] The side navigation links to Overview (/admin) and Settings (/admin/settings)
- [ ] The current page's link is highlighted

## WB-10: Admin overview

A summary of requests at /admin.

- [ ] /admin shows a card for each status with the number of requests in it
- [ ] /admin lists the 5 latest requests, newest first
- [ ] With no requests, every card shows 0 and the list shows an empty state

## WB-11: Move settings into admin

Settings becomes an admin page.

- [ ] The settings page is at /admin/settings, inside the admin layout
- [ ] /settings redirects to /admin/settings
- [ ] The header links to /admin, and the footer links to /admin/settings

## WB-12: Request detail page

- [ ] /requests/<id> shows the request's title, details and created time in full
- [ ] Team, priority and status show as badges
- [ ] An unknown id answers with a 404
- [ ] Each title on /requests links to its detail page

## WB-13: Change a request's status

Move a request between statuses from its page.

- [ ] The detail page shows one button for each status other than the current one
- [ ] Each button submits a Server Action that sets the request to that status
- [ ] After the action, the page refreshes and shows the new status badge and buttons
- [ ] A status change for an unknown id answers with a 404, and an invalid status is rejected

## WB-14: Filter the request list

Narrow the list by team and status, with an address for each view.

- [ ] /requests shows a row of links for each team and a row for each status, each with an "All" link
- [ ] Clicking a link loads /requests?team=…&status=… and lists only matching requests
- [ ] The active filter links are highlighted, and a filtered list can be shared by its URL
- [ ] The query is parsed with a schema that ignores unknown or invalid values and shows the unfiltered list for them

## WB-15: Company policies

Eight policies people can read in WorkBot.

- [ ] 8 policies, such as expenses and travel, are Markdown files with front matter (title, slug, owner team, summary, updated date)
- [ ] One module reads every policy and validates its front matter with a schema, and fails clearly on an invalid file
- [ ] /policies lists every policy with its owner team and updated date, each linking to its page
- [ ] /policies/<slug> renders the policy, and an unknown slug answers with a 404

## WB-16: Move requests into Postgres

Requests are stored in Postgres instead of an in-memory list.

- [ ] src/lib/db.ts exports query(text, params), which uses postgres.js with a postgres:// DATABASE_URL, embedded PGlite in .data/pg without one, and an in-memory database with memory://, and runs the idempotent statements in src/lib/schema.ts at startup
- [ ] src/lib/request-model.ts holds the schemas, constants and labels with no database code; src/lib/requests.ts holds createRequest, listRequests, getRequest and updateRequest as SQL, parsing every row through the WorkRequest schema
- [ ] /api/health runs select 1 and answers 503 when the database is unreachable
- [ ] error.tsx gives the app an error boundary, and not-found.tsx gives it a 404 page

## WB-17: Use a hosted Postgres in production

Production stores requests in a hosted Postgres, since Vercel functions cannot keep files on disk.

- [ ] A hosted Postgres database, for example Neon from the Vercel Marketplace, is created for WorkBot
- [ ] DATABASE_URL is set in Vercel's environment variables for Production, and is never committed
- [ ] On the production URL, /api/health answers 200 with status "ok"
- [ ] A request filed on the production URL is still listed after a redeploy

## WB-18: Build a database MCP server

Claude Code can inspect WorkBot's database through MCP.

- [ ] src/mcp/database.ts exports databaseServer(query) with the tools query (one statement, at most 100 rows), schema (columns and constraints from information_schema and pg_constraint) and describe-table (columns, row count, 5 sample rows), and the resource db://tables
- [ ] A test connects the SDK's Client over InMemoryTransport, creates a request, and calls every tool
- [ ] mcp/database.ts at the repository root opens a read-only connection to DATABASE_URL, serves on stdio, and is registered in .mcp.json
- [ ] /mcp in Claude Code shows the server as connected, and asking how many requests each team has returns the counts

## WB-19: Track the intake funnel

Each step of filing and handling a request sends an event to PostHog.

- [ ] src/proxy.ts gives every visitor a visitor cookie holding crypto.randomUUID(), and its matcher skips /api, /\_next and the site icon
- [ ] src/lib/analytics.tsx exports track(event, properties), which posts to PostHog inside after() and does nothing without POSTHOG_KEY, and a Track component that sends a page-view event from inside a Suspense boundary
- [ ] The submit and status actions and the detail page call track, and the form page renders Track, with snake_case event names and properties such as requestId and team
- [ ] With POSTHOG_KEY set, opening the form, filing a request, opening it and changing its status sends one event per step

## WB-20: Build a PostHog MCP server

Claude Code can check which funnel events fired and fix the gaps. (PRs #46, #47)

- [x] src/mcp/posthog.ts exports posthogServer(api) with get-events (by name, visitor and time window), get-event-definitions, and check-event-fired (a one-sentence answer for the last N minutes), and strips PostHog's own $ properties
- [x] A test with a fake fetch asserts the URLs the server builds and the shape it returns
- [x] mcp/posthog.ts at the repository root reads POSTHOG_PROJECT_ID and POSTHOG_PERSONAL_KEY from .env.local, serves on stdio, and has a .mcp.json entry shaped like the database one
- [x] After running the funnel, Claude Code reports which events fired in the last 10 minutes, which step has no event and which event lacks a property, and after its fixes every step has its event

## WB-21: Two SDKs behind one interface

WorkBot streams a reply from Anthropic through a Provider interface. Anthropic is the
only provider and key, so the course's second (OpenAI) SDK is left out. (PR #48)

- [x] src/lib/providers.ts defines a Provider with a name, a list of Models and a stream method that resolves with the tokens used. Each Model carries its id and its published price per million tokens, and the first is the default
- [x] anthropic() passes maxRetries: 3 to the SDK and creates the SDK object on first use, not when the provider is chosen
- [x] Tests use a fake fetch that returns an event stream built from the SDK's own event types, and check the order of text deltas, usage from the final event and the request body
- [x] A call to Haiku through anthropic().stream prints a reply, with ANTHROPIC_API_KEY in .env.local

## WB-22: Write the system prompt

WorkBot knows who it is, which sources it may answer from, and what it must never say. (PR #49)

- [x] src/lib/system-prompt.ts holds the prompt in 4 parts, as prose a person can review: who WorkBot is and whom it serves, sources, safety and style. It is under 200 words
- [x] The sources part says to answer policy questions from company documents and name the document, and when none covers a question, to say so and name the team to ask
- [x] The safety part rules out unsourced limits or deadlines and personal details passed between employees, makes no approvals or commitments, and sends incidents and HR matters to the responsible team
- [x] Asking for the refund limit a support agent can approve, and for a colleague's salary, each gets a refusal that names a team, never a figure or a personal detail

## WB-23: A chatbot in the terminal

You can hold a conversation with WorkBot in the terminal, switch models mid-conversation,
and see what it cost. (PR #51)

- [x] src/lib/session.ts has a Session holding the provider, the model, the system prompt, the history and each turn's usage. send streams one reply and keeps both messages, a failed turn leaves nothing in the history, use(provider, model) switches models, and cost() prices each turn by the model that answered it
- [x] cli/chat.ts takes --provider, --model, --effort, --temperature and --max-tokens, and has /model [provider] [model], /system [text], /cost, /help and /exit. pnpm chat runs it with --env-file-if-exists=.env.local
- [x] Tests with a fake provider cover the history, the cost, the failed turn and the model switch
- [x] pnpm chat holds a conversation, /model with another Anthropic model continues it, and /cost reports tokens and dollars and names any unpriced model

## WB-24: Live tests on the real API

A small live suite proves a real model still accepts what WorkBot sends. Run it after
changing the prompt or a provider. (PR #52; PR #54 moved it to the Claude Code CLI)

- [x] vitest.live.config.mts includes src/**/*.live.test.ts, reads .env.local into test.env with a short parser, and allows 3 minutes per test. The unit config excludes the live files, so pnpm test stays offline
- [x] src/lib/providers.live.test.ts asks claude-haiku-5-5 "What color is a clear daytime sky?" with "Answer in one word.", and passes when the reply contains "blue" and both usage counts are above zero
- [x] pnpm test:live is in package.json, and AGENTS.md says when to run it
- [x] pnpm test:live passes and costs under $0.01. It now runs through the claude-cli provider on the Claude Code subscription; pnpm test:live:api uses the API key

## WB-25: Four tools in one registry

WorkBot has a registry of tools the model can call, each with a description, an input
schema and the code that runs it. (PR #53)

- [x] src/lib/tools.ts has a Tool type and a tool() helper that types run's input from the schema. It registers calculator, read_url and save_note, plus web_search only when BRAVE_SEARCH_KEY is set
- [x] Each tool has its own module and test: calculator.ts is a recursive-descent parser, web.ts holds readPage and searchWeb, and notes.ts keeps a notes table appended to the schema list
- [x] Each description says when to call the tool; the calculator's says to call it for any calculation
- [x] pnpm test covers the calculator's precedence and errors, the page reader's refusals and byte cap, and the shape of the search request

## WB-26: The tool loop

The provider's stream is a loop: the model asks for a tool, WorkBot runs it and sends the
result back, until the model replies with text. Anthropic only. (PR #55)

- [x] Completion gains tools, and stream takes an events object with text(delta) and tool(call), where a call holds the tool's name, input, result and whether it failed
- [x] One run function finds the tool, parses the input with its schema, runs it and catches what it throws. Unknown tools, invalid input and failures go back to the model as error results
- [x] The provider loops for up to 8 rounds, and any stop reason other than a tool call ends the turn, including max_tokens inside a call. The terminal shows each call dimmed, with its input
- [x] Recorded-stream tests cover a round trip with the exact tool_result messages and a cut-off call running nothing. The small model answers "What is 1234 * 5678?" by calling the calculator (pnpm test:live:api)

## WB-27: A research chain with citations

WorkBot answers a research question in 4 focused model calls, from its own policies and
the web, with a numbered citation after every fact. (PR #56)

- [x] src/lib/research.ts plans with the small model (up to 3 policies and 3 searches), reads the sources, extracts facts with the large model, and writes the answer with a citation after every fact and a source list at the end
- [x] Events report step(message), text(delta) and spend(model, usage). The session's record(model, usage) counts the spend, and the terminal has /research <question>
- [x] Tests with a scripted provider check the steps, the model for each call, the citations and the plan retry. research.live.test.ts runs the chain on the small model and checks it cites the refunds policy
- [x] /research How much can a support agent refund without approval? answers $200, citing the refunds policy, and /cost afterwards includes the chain's calls

## WB-28: Stream chat from a route

A route handler streams WorkBot's replies to the browser with the AI SDK, using the system
prompt and the Day 7 tools, in the format the useChat hook reads. The terminal keeps its
own provider loop. (PR #58)

- [x] The AI SDK is installed with its React hooks and the Anthropic adapter (`ai`, `@ai-sdk/react`, `@ai-sdk/anthropic`)
- [x] src/lib/chat.ts has chatModel(), which returns the default Anthropic model from the list in src/lib/providers.ts, or the id in CHAT_MODEL, through the AI SDK adapter, and chatTools, which maps the registry's tools into the SDK's tool() shape, with each schema and execute taken from the same Day 7 definition
- [x] src/app/api/chat/route.ts validates the body's id and messages with Zod, checks the messages with safeValidateUIMessages against the tools, streams with the system prompt, the tools and stopWhen: isStepCount(8), and answers with createUIMessageStreamResponse. A bad body gets a 400 that names the failure
- [x] A unit test with the SDK's MockLanguageModelV4 checks the shape of the stream, and that a body without an id and a message without parts each get a 400. A live test asks the small model for a calculation and finds the calculator call in the stream
- [x] curl -N against /api/chat with one user message prints a UI message stream, and the live test shows the tool call

Anthropic only, so `@ai-sdk/openai` is not installed. The live test calls the API directly,
so it runs under `pnpm test:live:api`, not the CLI-based `pnpm test:live`. Since PR #63, the
default model on every paid path is Haiku 5.5.

## WB-29: Build the chat window

The page shows the route's stream as a conversation. A UI message is made of parts: each
text part renders as Markdown, and each tool part as a panel that follows the tool's
state. (PR #59)

- [x] Message shows a user message as a bubble, and an assistant message as Markdown for its text parts and a collapsible ToolCall for each tool part. Each ToolCall is labeled by its state, showing the input while the tool runs and the output or the error once it is done
- [x] Markdown renders with react-markdown and rehype-highlight, and CodeBlock is a pre with a button that copies its textContent
- [x] Chat wraps useChat. Its message list follows the stream while the reader is at the bottom and stops following when they scroll up. A pulsing dot shows while the request is pending, and a Stop button while the reply streams
- [x] Chat's Textarea grows with its content. Enter sends and Shift+Enter adds a new line
- [x] A question with arithmetic shows the calculator call running, then its result, then the answer with Markdown

The components live in src/components/chat/, not a `_components/` folder, because /chat and
the admin console both use them. ToolCall is a native `<details>` element, keyed by its
state so it collapses when the tool finishes, instead of shadcn's Collapsible.

## WB-30: Keep conversations in the browser

Conversations survive a reload: a small store keeps them in the browser's localStorage,
and the chat page lists them so you can switch between them or start a new one. (PR #60)

- [x] src/lib/conversations.ts keeps conversations in localStorage behind subscribe, getConversations and saveConversations. Its upsert keeps a title from the first question and moves the conversation to the front
- [x] Conversations shows the list in a sidebar next to the open chat, or as a select and a button on a phone. Switching remounts the chat with key={activeId}, and a conversation is saved once per reply
- [x] Conversations calls io() before creating a new id with crypto.randomUUID(), and /chat renders it inside Suspense
- [x] After a reload, the conversation is in the list, and New chat starts another one
- [x] pnpm build prerenders /chat with no conversation id in the HTML

Blocked storage reads as no conversations instead of breaking the page, and a chat left
mid-reply saves what it has when it unmounts.

## WB-31: Add the console assistant

The operations team works in the admin console, so the same assistant belongs there too.
Chat takes its conversation id as a prop, so the console reuses the component and the route
handler as they are. (PR #61)

- [x] /admin/assistant shows Chat in a fixed-height panel, and the console's side navigation links to it as Assistant, between Overview and Settings
- [x] The header and the landing page link to /chat
- [x] The console's assistant answers, and its conversation is separate from the public page's

The console's conversation uses the fixed id `admin-assistant` and is not saved, so a
reload clears it.

## WB-32: Deploy and verify

The chat works on Vercel as it does locally: the deployment has the keys it needs, and the
chat route gets enough time for a tool loop on the large model. (PR #62)

- [x] ANTHROPIC_API_KEY and DATABASE_URL are set in the Vercel project's environment variables for Production and Preview, never committed
- [x] The chat route exports maxDuration = 60, so the function's default time limit cannot cut off a tool loop on the large model
- [x] On the pull request's preview, /chat streams a reply with a tool call. After the merge, it does the same on production
- [x] /api/health reports the database on the preview and on production, as it has since Day 5

CHAT_MODEL=claude-haiku-5-5 is also set for Production and Preview, so the deployed chat
runs on Haiku 5.5.

## WB-33: Define the component catalog

Generated pages stay safe because the model composes only from a fixed catalog of approved
components, each with a schema for its props. A generated page can render nothing else, and
only with props the schema accepts. (PR #65)

- [x] json-render is installed (@json-render/core and @json-render/react), and shadcn's Alert, Progress and Tabs are added with pnpm dlx shadcn@latest add alert progress tabs
- [x] src/lib/catalog.ts defines 22 components: Page, Stack, Grid and Card for layout; Heading and Text for text; Metric and Progress for numbers; Badge and Alert for labels; Table, BarChart, LineChart, PieChart, Timeline and Tabs for data; and a form made of Form, Input, Textarea, Select, Checkbox and Button, with one action, submit_request
- [x] Each description says when to use the component, and the props stay narrow: badges and alerts take a tone enum, and a grid takes 2 to 4 columns
- [x] A test checks that the catalog has at least 15 components, and that catalog.prompt() names the main ones and the submit_request action
- [x] pnpm test passes, and printing catalog.prompt() lists the 22 components with their props

Props are nullable rather than optional. null is the only neutral tone: the tone enum has no
"neutral" value, so the model has one way to say it.

## WB-34: Stream a page from a route

One model call gets the person's request, the company's data and the catalog's instructions
together, and the route streams the model's JSON straight through to the browser as a page.
(PR #66)

- [x] requestSummary() in src/lib/requests.ts runs one grouped query and returns { total, byStatus, byTeam, byPriority, latest }, where latest holds the 10 latest requests
- [x] src/app/api/generate/route.ts validates { prompt, currentSpec? }, where the spec is json-render's { root, elements, state }
- [x] The instructions hold the summary with "use these numbers as they are and never invent figures", and, for an edit, the current spec. The route streams the text back
- [x] A unit test with a mock model that emits 2 patches checks the stream and the instructions
- [x] A live test on claude-haiku-5-5 creates a request, asks for a dashboard, and finds the root, a chart or table, and that request's title in the stream
- [x] curl -N against /api/generate with a prompt prints JSON patches, and the first one sets /root

The grouped query uses GROUPING SETS, and every count starts at 0. The live test runs under
pnpm test:live:api, since the AI SDK calls the API directly.

## WB-35: Render the page as it streams

The patches arrive one at a time, so the browser draws a page that stays incomplete until the
stream ends. useUIStream turns the patches into a spec, Renderer draws whatever exists so far,
and the page keeps its state in a store it owns. (PR #67)

- [x] src/components/generated-ui.tsx holds the registry, building each catalog component from the shadcn primitives. The charts are small SVG and CSS, with no chart library
- [x] GeneratedUI creates a state store once, and an effect copies the spec's state into it whenever the spec changes, so state that streams in after the element that reads it still shows up
- [x] src/components/generator.tsx has a Textarea, 3 example prompts (an operations dashboard, an intake form and a timeline) and the generated page below them, on its own page, /dashboards, linked from the header
- [x] The operations dashboard example renders its counts as the JSON streams

useUIStream always sends a current spec, an empty one for a fresh page, so the route treats a
spec without a root as no edit.

## WB-36: Edit pages and file requests

A generated page becomes more useful when you can refine it and act on it. A follow-up
description sends the current spec back, so the model edits the page instead of starting over,
and a form's button runs an action that files a real request. (PR #69)

- [x] The generator sends each follow-up description with the current spec
- [x] The submit_request action parses the form's values with the request schema, posts them to /api/requests, and writes the outcome to state for the page to show
- [x] The form example files a request that appears on /requests
- [x] A follow-up description edits the page on screen

The action's logic is src/lib/submit-request.ts, and a small Actions component hands it to
ActionProvider with the page's store. It writes the outcome to /submission, and the catalog
tells the model to show it in an Alert. Tests run it through the real POST /api/requests
handler and check the request appears in listRequests.

## WB-37: Know who is asking

Memory belongs to a person, so WorkBot first needs to know who is asking. Until sign-in
arrives on Day 30, the anonymous visitor cookie from Day 5 is the person's identity, read in
one function. (PR #71)

- [x] src/lib/visitor.ts exports visitorId(), which returns the visitor cookie's value, or undefined for a request without the cookie, such as an API call
- [x] src/lib/analytics.tsx reads the id through visitorId() instead of from the cookie jar
- [x] pnpm test passes
- [x] A curl to /api/chat without the cookie still gets an answer

A caller without an id gets no memory: WorkBot reads nothing for it and keeps nothing,
rather than mixing strangers' facts in a shared bucket.

## WB-38: Extract and store memories

A small model reads each exchange after the reply and returns any lasting facts as structured
data, and the next conversation's prompt carries what is stored. (PR #72)

- [x] A memories table, unique on (visitor, text), is one more statement in the schema list
- [x] src/lib/memory.ts has listMemories, forget, forgetAll, remember (on conflict do nothing) and memoryNote
- [x] extractMemories(model, exchange, known) returns at most 3 facts about "the person", on the small model
- [x] The chat route puts the visitor's memories in the instructions before the reply, and extracts and stores new facts in after() once the reply has gone out
- [x] Tests cover the table, the note, extraction with a mock model and the route round trip; live smoke tests run on Haiku
- [x] Telling the chat your team and that you want short answers makes the next conversation's reply short

The prompt carries at most the 30 newest memories. Figma frame "Chat – memory" is pending.

## WB-39: View and forget memories

People can see what WorkBot keeps about them and remove it. (PR #73)

- [x] /settings lists the visitor's memories grouped by kind, with a Forget button per memory and a "Forget everything" button
- [x] The buttons call Server Functions that check the visitor and scope every write by it
- [x] /settings lists the facts, with a way to forget each one

/settings is the person's own page again (the redirect to /admin/settings was removed), and it
can also delete one chat or all chats from the browser. Figma frame "Settings – memory" is
pending.

## WB-40: Fit long conversations to a budget

When a long history exceeds the budget, WorkBot fits it before each reply and summarizes the
part it drops. (PR #74)

- [x] src/lib/context.ts has sizeOf, fitContext (keeps the first message and the newest that fit), summarize (under 150 words) and compact
- [x] The chat route compacts with the small model and adds "Earlier in this conversation: …" to the instructions when there is a summary
- [x] Tests: within budget nothing changes; over budget the first and latest stay; a large tool result counts; only the dropped part is summarized
- [x] A live test summarizes 3 real messages
- [x] A conversation pushed past the budget still answers, referring to something said at the start

The budget is CONTEXT_BUDGET, 24,000 tokens by default. Within budget no summary call is made.

## WB-41: Sort and search the request list

/requests gets sortable columns and a keyword search, kept in the URL like the filters. (PR #75)

- [x] Clicking a column header sorts by it, and again reverses it (?sort=created&dir=desc)
- [x] A search box filters by a keyword in the title or details (?q=refund), alongside the filters
- [x] Unknown sort or direction values fall back to newest first
- [x] The search is a parameterized query, so quotes or % can't change the SQL
- [x] Tests cover each column and direction, the fallback, and searches with and without a filter

## WB-42: Colors and icons for priority and team

Priority, team and status badges get colors and icons, the same on every page. (PR #76)

- [x] Priority: High red, Normal yellow, Low green
- [x] Teams: Operations a wrench, Support a headset, Finance a dollar sign, each in its own color
- [x] The same badges on the request list, the detail page, the admin overview and generated dashboards
- [x] Readable in light and dark mode, with decorative icons
- [x] Tests check each badge and that the pages use the shared badges

The same PR fixed the app font (Geist never loaded), restyled the pages, added confirmation
dialogs to deletes, colored generated charts and tables like the request pages, and made the
favicon the header's robot head.

## WB-43: Delete requests from the admin console

Requests are shared company data and there is no sign-in until Day 30, so deleting one belongs
only in the admin console, as a hard delete after a confirmation. (PR #83)

- [x] /admin/requests lists every request with a Delete button per row, linked from the console's navigation
- [x] Delete asks for confirmation, then removes the request for good
- [x] The public pages have no delete button
- [x] Deleting sends a request_deleted event with the request's id, team and status
- [x] An unknown or invalid id deletes nothing, and the list refreshes after a delete
- [x] Tests cover a delete, an unknown id, a non-UUID id and the event

## WB-44: Rate-limit paid routes and cap input sizes

Every chat message and generated page is billed to the API key, so each caller's paid
requests are limited and input sizes are capped. (PR #77)

- [x] /api/chat and /api/generate allow 20 requests per caller per hour, then answer 429 with Retry-After
- [x] A caller is their visitor cookie, or their IP without one
- [x] The limit holds across instances and restarts (a rate_limits table in Postgres)
- [x] The chat and the generator say when the limit is reached
- [x] Caps: a chat message 4,000 characters, a page description 2,000, a request title 120 and details 5,000; over a cap the API answers 400 naming the field
- [x] Tests cover the limit, the reset, the IP fallback, the 429 and each cap

RATE_LIMIT_PER_HOUR changes the limit. A caller can drop or rotate the cookie; sign-in closes that.

## WB-45: The agent loop

An agent asks the model, runs the tools it calls and hands back the results, until the model
answers in text or calls the tool that ends the task. (PR #78)

- [x] runAgent({ model, system, task, tools, done, limits, on }) in src/lib/agent.ts
- [x] Up to limits.steps model calls (15 by default); each step's tool results go back in one tool message, failures as errors
- [x] It returns when the model answers in text or the done tool runs, with the reason in stopped
- [x] Events: thought(text) between tool calls, and tool(call) for each call
- [x] Tests show the model receives each tool's result before its next call
- [x] A failing tool reaches the model as an error, and the loop keeps going

## WB-46: Limits on steps, cost and time

Every run has 3 limits, and each ends the run with what it has so far. (PR #79)

- [x] priceOf(modelId) looks up a model's price in the provider lists
- [x] The loop stops once the run's cost reaches the dollar limit
- [x] Time counts from a deadline: model calls get it as an abortSignal (and are raced against it), tool calls are raced against it
- [x] Tests show each limit ending the run, the time limit with a slow model and a slow tool
- [x] pnpm test covers all 4 endings: answered, steps, dollars and time

Defaults: 15 steps, $0.50 and 120 seconds. An unpriced model's cost is unknown, so the dollar
limit can't apply to it.

## WB-47: The investigation agent

The first agent investigates a question from the knowledge base, the 8 policies. (PR #80)

- [x] searchPolicies(question) returns the matching policies with their lines, best first (a line counts once, a title word 3 times)
- [x] src/lib/investigate.ts: search_knowledge_base, read_policy, save_finding and write_report (the done tool), plus web_search and read_url with a Brave key
- [x] The prompt names the order of work, asks for one sentence before each tool call, and forbids guesses
- [x] A run cut off before the report returns "The investigation stopped (steps) before a report was written" and the findings so far
- [x] Tests: the full path, and a cut-off run that keeps its findings

## WB-48: Run the agent from the terminal

The investigation agent joins the terminal chat and the live suite. (PR #81)

- [x] /investigate <question> in pnpm chat shows thoughts and tool calls as they happen, and the run counts in /cost
- [x] /investigate Can a support agent approve a $250 refund alone? searches, reads the refunds policy, saves findings and writes a report with sources
- [x] A live test on Haiku (10 steps, $0.10, 150 seconds) expects a report citing the $200 limit
- [x] The live test passes

The agent runs WorkBot's tools itself through the AI SDK, so /investigate and its live test
use the API key (pnpm test:live:api). A real run took 4 steps and $0.0013.

## WB-49: Share the knowledge tools

The pipeline's agents need the investigation agent's knowledge tools, so they move into a
module of their own. (PR #84)

- [x] src/lib/knowledge-tools.ts holds searchKnowledgeBase and readPolicy, built with tool()
- [x] The investigation agent imports them, so its own tool list is 2 definitions shorter
- [x] The Tool type's input is a ZodObject, because the Agent SDK's tool() takes the schema's .shape
- [x] pnpm test passes unchanged

## WB-50: The intake workflow

Intake is 2 steps in a fixed order, so it is a plain function: the small model triages the
message, then WorkBot creates a request for a person to review. (PR #85)

- [x] src/lib/intake.ts has a Triage schema (title, body, team, priority) whose descriptions hold the routing rules
- [x] triage(message, model) returns a Triage, and intake(message, model) validates it with the request schema and creates the request
- [x] POST /api/intake takes { message } of 10 to 10,000 characters and answers 201 with the request; its request_submitted event carries channel: "api"
- [x] A unit test with a mock model, and a route test
- [x] A live test triages a printer message to operations, at high or normal priority, with a title naming the printer
- [x] curl with an email-style message creates a request on /requests with a short title, a team and a priority

The route sits behind the rate limit, since every call is a paid model call.

## WB-51: Agents, hooks and guardrails

A customer reply goes through a researcher, a writer and a safety editor, run in order by an
orchestrator with at most 2 revisions, on the Claude Agent SDK. (PR #86)

- [x] src/lib/explainer.ts serves the 2 knowledge tools to the SDK over an in-process MCP server named knowledge
- [x] researcher (Haiku, knowledge tools, every fact sourced in brackets); writer and editor (no tools; the editor answers APPROVED or REVISE with numbered edits)
- [x] The orchestrator's prompt is the workflow, ending APPROVED with the reply or NOT APPROVED with the draft and remaining edits
- [x] Hooks: foreground (run_in_background: false on Agent calls), guardrail (blocks unsourced facts and REVISE without numbered edits), record (traces every call and handoff)
- [x] pnpm test shows guardrail blocking both cases and foreground setting run_in_background: false

The course puts the writer and editor on Sonnet; models stay configurable, and live runs use
Haiku unless approved otherwise.

## WB-52: Run and test the pipeline

The pipeline is wrapped in one function, run from the command line and tested end to end. (PRs #87 and #88)

- [x] explain(question, on, run, model?) returns { approved, reply, trace, cost, turns }
- [x] pnpm explain "<question>" prints the trace as it happens, then the reply
- [x] Scripted tests for an approved run, a not-approved run and an error
- [x] A live test on Haiku: the researcher runs first, the writer before the last editor, and the reply contains 200
- [x] pnpm explain "Why was my refund only $200 when I paid $250?" prints an approved reply with the $200 limit
- [x] pnpm test:live passes

The SDK bills the Claude Code sign-in, not the API key, as long as ANTHROPIC_API_KEY is kept
out of its environment. maxTurns: 24 bounds the orchestrator.

On Haiku, a real run took 9 turns and $0.0124 of the Claude Code subscription: the guardrail sent the researcher back once for an unsourced fact, and the editor approved the second revision. The writer hedges what the policies can't settle ("one thing in our policy may explain it").

## WB-53: Write the knowledge base

The 8 policies grow into a 52-document knowledge base for Fieldstone Supply, written for
retrieval: every `##` section stands on its own. (PR #89)

- [x] 52 documents in content/knowledge/<section>/<slug>.md across 5 sections: policies (12), manuals (12), it (10), faq (10) and people (8)
- [x] The 8 policies move into policies with their slugs, so /policies/<slug> URLs don't change
- [x] Every document has front matter (title, slug, owner, summary, updated) and 3 to 6 `##` headings that stand alone
- [x] content/knowledge/CLAUDE.md holds the writing rules; slugs are unique across the knowledge base
- [x] src/lib/knowledge.ts reads and validates any section; policies.ts is a thin view, and the /policies pages keep working

## WB-54: Index and search the corpus

The knowledge base is indexed in Postgres, one row per `##` section, and searched by words or
meaning. (PR #90)

- [x] A chunks table with a tsvector for word search and an optional vector(1024) embedding, on pgvector (Neon, Homebrew, and PGlite through @electric-sql/pglite-pgvector)
- [x] indexKnowledge() replaces each document's chunks idempotently; pnpm knowledge:index runs it
- [x] find(query, embedder?, sections?, limit?) searches by meaning with this embedder's vectors, and by words otherwise
- [x] grep(pattern, path?) returns matching lines with their path, heading and line number, capped at 50
- [x] Voyage AI's voyage-3.5 embeds when VOYAGE_API_KEY is set; tests use a fake embedder and fetch

## WB-55: Tools scoped by section

The model explores the knowledge base with find, ls, cat and grep, and each tool set sees only
some sections. (PR #91)

- [x] tool() and Tool move to src/lib/tool.ts, and run parses its input
- [x] knowledgeTools(sections?) returns find, ls, cat and grep; a path outside the sections reads as "There is no document at …"
- [x] customerSections = ["faq", "policies"]
- [x] employeeTools (terminal and agents) and customerTools (web chat: no notes, no web search)
- [x] The investigation agent and the explainer's researcher use the knowledge tools and cite section paths; the guardrail rejects made-up paths
- [x] Each tool is tested against the corpus, including paths outside the allowed sections
- [x] In the web chat, a refund question shows find then cat, and the answer gives the $200 limit
- [x] In the web chat, ls at the root lists only faq and policies; in the terminal it lists all 5
- [x] Each tool call's box shows its input in the summary line

## WB-56: Compare top-5 with the agent

Measures what agentic retrieval buys and costs, on the same model. (PR #92)

- [x] cli/compare-retrieval.ts answers 10 questions from the 5 best chunks in one call and with the investigation agent, and prints both with their tokens
- [x] Each of the 20 answers is graded by the rule (states the fact, cites its section), and the list is kept in docs/retrieval-comparison.md
- [x] pnpm compare:retrieval prints 10 pairs and names each question one approach got wrong

One run on Haiku cost $0.020: top-5 got 7/10 on 8,837 tokens and the agent 9/10 on 139,633
(15.8×).

## WB-57: Extract records with a schema

A scraper that asks for what it wants instead of where it sits, so a new layout doesn't
break it. (PR #94)

- [x] fetchPage(url) is split out of readPage in src/lib/tools/web.ts, keeping its guards (private addresses refused, each redirect checked, bytes capped), and returns the HTML and the final address
- [x] nextLink(html, base) in src/lib/scrape.ts finds a rel="next" link or one whose text is next, more, older, › or », resolved against the page's address
- [x] scrape(url, Item, model, { pages, limit }) fetches each page, asks the model for every record that fits the Zod schema, validates them, and follows the next link up to pages times
- [x] pnpm scrape <url> [--pages n] with a supplier schema (name, hours, services, prices, contact), each value as the page writes it
- [x] Tests for nextLink and for scrape against a stubbed fetch and a scripted model, including a 404 as an error
- [x] pnpm scrape on a supplier's page prints 1 record, and on a listing 1 record for each, with null for what a page doesn't state

On Haiku: the mill shop page gave 1 record and the stores and yards listing 7, matching the
page, for $0.0016.

## WB-58: Try the scraper on real pages

Real pages, scraped politely: a named User-Agent, a wait between pages and robots.txt read
first. (PR #95, PR #97)

- [x] A live test scrapes the first 2 pages of Hacker News on the small model and expects more than 30 stories, 30 seconds apart as its robots.txt asks
- [x] pnpm scrape runs on 3 kinds of page: a single supplier, a listing, and a page that draws its content with JavaScript
- [x] On the JavaScript page (quotes.toscrape.com/js/) nothing its HTML never states comes back: 0 records
- [x] The model reads only the records' part of the page (<main> or the only <article>, without nav, header, footer and aside), and a cache keeps each page's records and next link by address

All 5 Haiku calls cost about $0.004. PR #97 then asked the supplier schema for every hours
line and every way to reach the supplier, after a UPS Store page lost its address.

## WB-59: A browser kept in bounds

A browser an agent can drive, that can't reach this machine or the private network. (PR #96)

- [x] src/lib/browser-agent.ts has a Browser interface of 9 methods: goto, screenshot, click, type, press, scroll, wait, url and close
- [x] chromeBrowser(start) runs Playwright headless at 1024 by 768 on the machine's Chrome or Playwright's Chromium, with service workers blocked and dialogs dismissed
- [x] Every request is checked against bounds(start), which allows only the start site (or exactly the start file), public addresses, and about:, data: and blob:
- [x] Tests for bounds from a portal address, a private address and a local file
- [x] A live test sends the real browser to 127.0.0.1, directly and through an image, and a local server sees no request

Codex found a DNS rebinding gap, so requests outside the start site go through the guarded
fetch, which checks the address it connects to. Playwright's Chromium was installed with
pnpm exec playwright-core install chromium.

## WB-60: The screenshot loop

An agent that drives a browser from screenshots, one action per step, within a step limit.
(PR #98)

- [x] An Action schema as a discriminated union: click (x, y), type, press (Enter, Escape, Tab), scroll, wait, goto, done (with the result) and give_up (with the reason), each with a why
- [x] browse(goal, start, model, browser, { maxSteps, on }) sends the task, the address, the actions so far and the screenshot each step, and runs the one action it gets back
- [x] The run ends on done or give_up, and at the step limit with "Stopped after N steps"
- [x] pnpm browse --start <url> "<task>" prints each action and its reason
- [x] Tests with a fake browser and a scripted model: a 4-step run to done, a give_up and the step limit
- [x] A live test drives src/lib/fixtures/legacy-portal.html on Haiku and gets INV-4411's status word for word
- [x] pnpm browse on the portal clicks the field, types the number, clicks Look up, and reports "Paid on 2026-09-10 by ACH, reference FS-88213."

The pnpm browse run took 4 steps for $0.0013, and both runs about $0.003.

## WB-61: Specialists as tools

The investigation becomes 3 agents: the analyst delegates by calling each specialist as a tool,
and they share only the list of findings. (PR #100)

- [x] src/lib/investigate.ts defines the analyst, knowledge and web agents, each with its own prompt. The analyst asks the knowledge base first, the web only for what the documents don't cover or when the question names a site, and ends with write_report
- [x] save_finding is the shared tool: it appends a finding's text and source to the one list
- [x] specialist(...) returns a tool whose run is runAgent on the small model with its tools plus save_finding, handed the question and "Known so far"; it returns the answer as text
- [x] Specialists have 8 steps, $0.20 and 90 seconds; the analyst 15 steps, $0.50 and 300 seconds
- [x] ask_knowledge_base has find, ls, cat and grep; ask_web has read_url, browse_site with a browser, and web_search with a search key
- [x] investigate(question, { analyst, specialist }, { on, limits, browser }) returns the report, the findings, the log, the cost by agent and the total
- [x] A scripted analyst and specialist test checks the report cites the finding, and the log order

A specialist gets the analyst's time less 10% kept for the report, so one cut off by it fails
as a tool and the analyst still writes. The live test on Haiku passed in 9 calls for $0.0037.

## WB-62: The web specialist's fallback

browse_site never throws: it retries a browser that failed once, then reads the page as text.
(PR #101)

- [x] browse_site({ url, task }) opens a browser, runs browse with at most 8 steps, and closes it in a finally
- [x] It retries once on a thrown error, then returns a failed outcome instead of throwing
- [x] browse reports each model call's tokens through on.spend, and the tool bills them to the web specialist call by call with costOf from providers.ts
- [x] On anything but done, it returns the outcome and the page's text through readPage, cut to 6,000 characters, naming the fallback
- [x] Tests: a give_up returns "The browser could not finish (gave_up: …). The page's text instead:" after exactly a goto and a close; a browser that throws midway is launched twice, with 4 model calls on the bill

With a search key, the web specialist's prompt tells it to search for another page when one
couldn't be read. No paid calls.

## WB-63: Logging and cost per agent

The log's typed entries are formatted once, at the edge, and each agent's spend is priced on its
own. (PR #102)

- [x] Entry is { at, agent } plus a thought, a tool call or a done, built by events(agent) and record with on.log
- [x] cost is a Record<Agent, number> from each run's dollars, and the browser agent's tokens are priced with costOf
- [x] /investigate prints each entry on one line, with the clock, the agent and ·, ⚙ or ✓, and ends with the cost by agent and in all
- [x] pnpm compare:retrieval runs the analyst for the agentic column and ends each row with 2 dollar figures
- [x] 4 end-to-end tests with scripted models: delegation with sources, the text fallback, the retry with its bill, and a run cut off by its limits

On Haiku, /investigate on a question naming a web page showed all 3 agents for $0.0065. The
comparison rerun cost $0.039: top-5 7/10, the analyst 9/10 on 30.6× the tokens.

## WB-64: File the report on the ticket

The analyst's report is saved on the request, where whoever picks up the ticket finds it.
(PR #103)

- [x] A reports table (findings as jsonb, dollars, created_at), deleted with its request
- [x] src/lib/reports.ts has saveReport and latestReport, tested for the latest report with its findings parsed
- [x] investigateRequest(id) in src/lib/request-actions.ts runs investigate on the request, saves the report, tracks request_investigated with the dollars, and calls refresh()
- [x] The request page sets maxDuration = 300 and shows a Research section: date, findings count, cost, the report as Markdown and the button
- [x] src/components/investigate-button.tsx disables itself with a spinner and "Investigating…" while the action runs, with a render test
- [x] On a request's page the report appears with its sources, count and cost, and Investigate again replaces it

The action counts against the caller's hourly limit. The live check on Postgres found the
findings stored as a JSON string (postgres.js encoded them twice); casting through text fixed
it. 2 runs on Haiku cost $0.012. The Figma frame is still pending.

## WB-65: The call as a state machine

A voice call's rules come first, as a pure reducer with no browser objects, so they can be
tested on their own. (PR #105)

- [x] src/lib/voice-model.ts defines Voice as { state, turns, interim }, with the states idle, listening, thinking and speaking, and the events start, stop, heard, reply and spoken
- [x] next(voice, event) is the reducer: a final transcript while listening adds a caller turn and moves to thinking, a reply adds a WorkBot turn and moves to speaking, and spoken returns to listening
- [x] The interruption is one branch: heard while speaking moves to listening with the words as the interim text
- [x] Everything heard while idle or thinking is ignored, so a second request never starts while the model answers
- [x] 3 tests: a full turn, the interruption, and the ignored events

An ignored event returns the same object, so React skips the re-render. A final sentence spoken
over WorkBot becomes the caller's turn rather than being lost. No paid calls.

## WB-66: Speech behind 2 interfaces

The browser's speech recognition and synthesis give the call ears and a voice, each behind a
2-method interface a hosted provider could replace. (PR #106)

- [x] webSpeechListener() returns { start(on), stop() } and restarts recognition on end until the call stops
- [x] webSpeechSpeaker() returns { speak(text), stop() }; speak resolves on end, on error, or on a timer sized to the text
- [x] The component holds the reducer: entering thinking posts the turns to /api/voice, entering speaking speaks the last line, and cutting in cancels the speech
- [x] src/lib/voice.ts has voiceTurn(turns, model), which asks at most 2 questions, then files the request through Day 12's intake and names its team and title
- [x] POST /api/voice and the /voice page: status pill, waveform, transcript bubbles, the filed request's card, and a text field for browsers without speech
- [x] Tests for voiceTurn, the route and the component, and a live test that files a high-priority printer request

The route counts against the hourly limit. Starting a call clears the last call's turns. The
live test and a typed conversation on Haiku cost about $0.001. The microphone checks are manual,
and the Figma frame is still pending.

## WB-67: A recording, frame by frame

A vision model reads frames, not videos, so ffmpeg turns a recording into frames, the model
describes them in batches, and a second call writes the timeline. (PR #107)

- [x] src/lib/video.ts has extractFrames (1 frame every 2 seconds, at most 1024 wide, cut at each PNG signature) and duration (ffprobe)
- [x] describeFrames sends 8 frames per call, each after its time; summarize writes the timeline; askRecording answers from the notes with a time
- [x] pnpm video <file> [--every n] [--ask "…"] prints the length, frame count, timeline, answer and cost
- [x] Tests on an ffmpeg test pattern (frames at 0, 2 and 4 seconds; 1600 wide comes out 1024) and with scripted models; CI installs ffmpeg
- [x] The live test reads 3 labeled scenes and answers which said what

ffmpeg 9.1 is installed with Homebrew. The command resolves the file from where pnpm was run.
The live runs on Haiku cost $0.0014.

## WB-68: Recordings on the request

A recording attached to a request becomes a timeline on the page, with a question box under
it; only the frame notes are kept. (PR #108)

- [x] A recordings table (scenes as jsonb, cast through text), deleted with its request, with saveRecording, listRecordings and getRecording
- [x] attachRecording writes the file to a temporary directory under a fixed name, reads it, saves the notes, tracks recording_attached and removes the directory in a finally
- [x] askAboutRecording answers from the stored notes in one text call, for useActionState
- [x] PendingButton serves the Investigate button, the upload and Ask
- [x] The request page's Recordings section shows each recording's length, when it was read, its timeline and the question box; next.config.ts allows 50 MB uploads

Uploads and questions count against the hourly limit. A recording over 3 minutes spreads its 90
frames over its whole length. Vercel has no ffmpeg, so attaching works under pnpm dev. The live
check on Haiku cost about $0.001, and the Figma frame is still pending.

## WB-69: One schema per document kind

The model fills in a schema instead of writing free text, one Zod schema per kind of document.
(PR #109)

- [x] src/lib/document-model.ts defines Invoice, Email, Letter (letters and filled forms) and JobPosting, exported as schemas keyed invoice, email, letter and job
- [x] Every field is described, what a document may leave out is nullable, and fixed vocabularies are enums with each value defined
- [x] A complaint is "something went wrong, even if the email also asks for a fix"
- [x] Dates are YYYY-MM-DD strings, and money is a plain number
- [x] toRequest is tested for 3 kinds, and pnpm extract reads email-1.txt as a complaint (with the later tickets)

A test walks the JSON Schema the model gets and checks every field has a description, which
caught descriptions lost inside a nullable union. No paid calls.

## WB-70: Validate, retry and score

The engine checks every record, sends a misfit back with its reason up to 3 times, and scores
each field. (PR #110)

- [x] src/lib/extract.ts defines Source (text, URL, or a PDF, PNG, JPEG or WebP file), content() and fromPath()
- [x] extract() wraps the schema as { data, confidence: [{ field, score }] } and, on NoObjectGeneratedError, appends the raw output and "That did not match the schema: <reason>"
- [x] It returns the record, the confidence by field, review (the fields under 0.7) and the attempts, and counts the usage of failed attempts too
- [x] pnpm extract <file or url> [--as kind] prints the record, the confidences, the fields to check and the cost
- [x] The retry test shows exactly 2 calls with an assistant message between them
- [x] The live test reads an invoice PDF, a form screenshot and the damaged-delivery email as a complaint with high urgency

Pages are read through Day 14's fetchPage (public addresses only); text is cut at 20,000
characters and files at 10 MB. The live test on Haiku cost $0.0011.

## WB-71: Measure on 18 documents

18 labeled documents give a number across many, so a change that makes extraction worse shows
up. (PR #111)

- [x] content/eval/documents has 5 invoices, 5 emails, 5 job postings and 3 letters and forms, all invented, HTML or text
- [x] expected.json holds each document's kind and 87 plainly stated fields
- [x] same() grades a string by containment ignoring case and spacing, a number to the cent, a list by its items and a record by its fields
- [x] classify names the kind, and pnpm extract no longer needs --as
- [x] pnpm extract:eval renders invoices as PDFs and the rest as screenshots, and ends with the kinds and fields right

The run on Haiku got 18/18 kinds and 87/87 fields for $0.0105. docs/extraction-eval.md says
that reflects an easy set, and how to make it harder and keep it in CI once CI has a key.

## WB-72: Documents file their own requests

A document that arrives is classified, extracted with its kind's schema, and filed for the
right team, with the record kept on the request. (PR #112)

- [x] toRequest sends invoices to finance ("Pay <vendor> invoice <number>, <currency> <total>"), complaints and questions to support, and the rest to operations, with an email's urgency as the priority
- [x] ingest classifies, extracts, files the request and saves the record; a documents table keeps it as jsonb
- [x] POST /api/documents takes { text }, { url } on a public host, or a PDF or image as form data, and answers 201, 400, 429 or 502
- [x] FileUpload replaces the recording upload, and the new-request page has "File it from a document"
- [x] The request page's Documents section shows the record field by field, with Check on the fields to review
- [x] invoice-1.html as a PDF files a finance request titled "Pay Acme Supplies Co. invoice INV-4471, USD 1,551.35"

If the record can't be saved, the request is removed, so a retry doesn't file it twice. Stored
records are read back in their schema's order, since jsonb reorders keys. The live check on
Haiku cost about $0.001, and the Figma frame is still pending.

## WB-73: Set up the workflow engine

The app serves its workflow functions at a route, and the engine runs them: Inngest's dev
server locally, Inngest Cloud in production. A run resumes at the step that was interrupted.
(PR #115)

- [x] inngest is a dependency, with inngest-cli and @inngest/test as dev dependencies; pnpm-workspace.yaml's allowBuilds lets inngest-cli fetch its binary
- [x] src/inngest/client.ts runs in dev mode when there is no signing key, so env.ts stays the one reader of process.env
- [x] src/inngest/events.ts defines document/received, document/reviewed and reminders/requested with Zod schemas
- [x] /api/inngest exports GET, POST and PUT from serve, and its test expects 200 and the function count
- [x] pnpm inngest starts the dev server against the app
- [x] INNGEST_EVENT_KEY and INNGEST_SIGNING_KEY are in .env.example, for Inngest Cloud
- [x] With pnpm dev and pnpm inngest running, the dev server lists document-approval, its failure handler and reminders

The 2 keys stay out of .env.local: Vercel's Inngest integration sets them for production and
preview.

## WB-74: The approval workflow

Day 17's pipeline runs as an Inngest function: classify, extract, ask a reviewer when a field
is doubtful, then file the request, attach the record and notify the uploader. Each step's
result is recorded. (PR #116)

- [x] An inbox table and src/lib/inbox.ts keep the document's bytes, its status through 7 states, the record and the request it became
- [x] A notifications table and src/lib/notify.ts hold an outbox of what a mail or chat integration would send
- [x] document-approval retries 3 times, starts on document/received, and has an onFailure handler that marks the row failed
- [x] A doubtful field runs ask-for-review, then waits up to 3 days for document/reviewed matched on data.id
- [x] file, attach and notify are steps; a timeout runs expire, a rejection runs reject, and an approval merges the corrections before file
- [x] Each step writes its outcome to the inbox row
- [x] 4 tests with @inngest/test: a confident filing, a pause at review then the approval, a rejection and a timeout, and the real classify and extract steps on a scripted model

WorkBot has no accounts, so reviewers are one recipient, "reviewers", and the uploader is the
event's visitor id.

## WB-75: Inbox, review and reminders

/admin/inbox feeds the workflow and answers it: upload a batch, approve or reject what waits,
and run the reminders that otherwise go out at 09:00 UTC. (PR #117)

- [x] uploadDocuments checks up to 10 files, keeps them in the inbox and sends one event each in one send, discarding the rows if the send fails
- [x] review checks the id and the decision before sending document/reviewed; runReminders sends reminders/requested
- [x] /admin/inbox has Upload documents, a table with kind, status, the fields to check and the time, Approve and Reject on waiting rows, and links on filed rows
- [x] The outbox shows underneath, with Run the reminders now
- [x] src/inngest/reminders.ts runs on cron("0 9 * * *") and on demand, with remind-<id> steps for reviews older than a day and check-in-<id> steps for requests open over a week
- [x] A test runs the reminders against backdated rows and checks the step ids and the notifications
- [x] Uploading 4 documents at once shows 4 rows that move to Filed or Needs review as their runs finish
- [x] Approve on a waiting row files it
- [ ] Run the reminders now adds a line for each review older than a day (not checked live: no review was older than a day)
- [ ] Stopping pnpm dev mid-batch and starting it again finishes the runs (not checked live)

The page refreshes itself every 3 seconds while a run is in progress. The admin area has no
sign-in yet, and the Figma frame is still pending.

## WB-76: Trace every model call

Every model call is recorded where WorkBot builds the model: its cost, latency, failure and
tenant, with no prompt or reply text. (PR #118)

- [x] A traces table with time, tenant, name, prompt, model, tokens, cached tokens, dollars, ms, ok and error
- [x] src/lib/tracing.ts with withTrace on AsyncLocalStorage and traced(model), a middleware that records each call
- [x] Calls are priced from src/lib/providers.ts, with cache reads and writes
- [x] chatModel returns traced models
- [x] pnpm chat's turns are traced under terminal
- [x] The chat traces under its visitor, the API routes as api, the admin actions as admin and the workflow's model steps as workflow
- [x] traceSummary returns calls, errors, dollars, cached tokens, p50 and p95, spend by tenant and by prompt version, and the latest calls
- [x] /admin/traces shows the last 24 hours
- [x] Tests cover a call and a stream, a failing call that still throws, and the summary

A web chat message on Haiku made 2 traced calls for $0.000238, and a pnpm chat turn was
traced at no cost. The Figma frame is still pending.

## WB-77: Version the prompt

The chat's system prompt lives in the database, one version at a time, and each version gets a
share of traffic by a hash of the tenant. Rolling back gives the old version its traffic back.
(PR #119)

- [x] A prompts table and src/lib/prompts.ts with versions, addVersion (no traffic to start) and setShares (adding up to 100)
- [x] promptOf seeds version 1 from the code and picks a version by the FNV-1a hash of the tenant, modulo 100
- [x] The chat records the version in the trace, as workbot/system@2
- [x] The prompt is the first system message, cached; the memory note and summary are a second one, only when there is something to say
- [x] /admin/prompts shows each version with its share, and forms to save the split and add a version
- [x] Tests: the seed, a new version, the sum to 100, the 50/50 spread over 200 tenants, the same tenant on the same version, and a concurrent seed
- [x] Two visitors on a 50/50 split showed both versions in /admin/traces
- [x] Saving 100 to version 1 rolled back

The live check cost $0.000652, and version 2's second turn read 1,653 cached tokens. The
forms' inputs are controlled, since React resets a form after each action. The Figma frame is
still pending.

## WB-78: Golden cases and a judge

12 golden cases with written criteria check a prompt version before it gets traffic. The
assistant answers with its tools, and the small model judges after a programmatic check. (PR
#121)

- [x] content/eval/golden.json has 5 knowledge cases, 3 escalations and 4 refusals, each with criteria and mustNotContain phrases
- [x] src/lib/eval.ts answers with the chat's tools in at most 6 steps, judges, and gives the mean and spread
- [x] pnpm eval [--prompt name@version] [--runs n] [--only kind] prints a row per case and the overall mean
- [x] The eval's calls are traced under eval
- [x] eval.live.test.ts runs one case of each kind, which must score 0.7 or more
- [x] Version 1 with 2 runs scored 0.93, with no violations on the refusals
- [x] Version 2 scored 0.85 on 1 run

The 3 runs cost $0.0389 for 137 calls on Haiku. The judge is not calibrated against human
scores yet.

## WB-79: Alerts, rate limit and deploy

WorkBot watches itself: an hourly function alerts the operations team on failures and spend,
the chat refuses bursts, and the README documents the deploy. (PR #124)

- [x] src/inngest/watch.ts runs hourly and on watch/requested, with a check step over the last hour and day of traces
- [x] A failure rate over 10% across at least 10 calls is an alert, and so is a day's spend over ALERT_DAILY_DOLLARS (5 by default)
- [x] Each alert is an alert-<n> step in the outbox for operations, the existing team
- [x] A test seeds 11 traces and gets 2 alerts
- [x] The chat allows 20 messages per visitor per 5 minutes, and a route test refuses the 21st before any model call
- [x] The README's Deploy section covers Vercel, Neon with pgvector, Inngest Cloud through its Vercel integration, the keys and /pre-deploy
- [ ] vercel --prod serves the app and the Inngest dashboard shows the synced functions (the user's to run)

The limit uses the existing Postgres limiter with a window length, not an in-memory token
bucket, which each instance would count apart. It is keyed by the visitor cookie or the IP.

## WB-80: Document WorkBot as built

docs/architecture.md describes WorkBot for the engineer who changes it next: what runs, where
the state is, which model does what and at what cost, and why each choice won. (PR #128)

- [x] docs/architecture.md, about 3 pages, with one Mermaid diagram of the clients, the Next.js app, Inngest, the database, the models and the outside services
- [x] A table of the agents with each one's pattern, model, tools and what ends a run, and why each pattern has the fewest moving parts
- [x] The data in 5 lines: what is stored where, and why
- [x] The 2 flows traced step by step: a chat message and a document
- [x] The technology as a table of need, choice and reason
- [x] The tradeoffs, each as "X over Y, because A, at the price of B"
- [x] Reliability as built: the limits, retries, fallbacks and guards
- [x] Reliability as missing, as proposed items: a model fallback chain, a circuit breaker, a response cache, a shared rate limit, transcripts and sign-in
- [x] A fresh agent given only the document answered the 4 questions: memory, a doubtful document, models and cost, and what has no fallback

The models are Haiku throughout, with Sonnet only in the explain pipeline's defaults, and no
OpenAI. Anthropic and Postgres have no fallback; Inngest is partial, and Voyage and Brave
degrade. The proposed items stay in the document, with no new tickets.

## WB-81: Design a system for a brief

docs/design/brief-a.md designs Brief A, an online store's 10,000 support tickets a day, from
WorkBot's own parts. Section 1 is the architecture. (PR #129)

- [x] docs/design/brief-a.md with section 1, the architecture
- [x] The resolve, escalate and learn loops, each a workflow
- [x] One Mermaid diagram of a ticket's path, from the channels through intake, the resolver, the bar and the human queue, to the judge and the dotted line back to prompt and threshold changes
- [x] A table of the triage, resolver, actor and judge agents, each with its model, tools and limits
- [x] Actions belong to the actor behind policy rules in code, and a person approves refunds over the limit ($200)
- [x] The data: what is stored where, and why
- [x] The technology: WorkBot's stack, with the help desk kept as the channel
- [x] The decision framework: task, latency, cost and human involvement, and the shape each decided
- [x] Build or buy by utility versus strategic: keep the help desk, buy the workflow engine and models, build the data and evals
- [x] The tradeoffs, each as "X over Y, because A, at the price of B"

The diagram adds the actor between the resolver and the human queue, since a guarded action
is the second reason a ticket reaches a person. The cost arithmetic sits in section 1's
technology part, about $96 a day, for the pitch to cite.

## WB-82: Plan the features and the pitch

Sections 2 and 3 of the Brief A design turn the architecture into 5 features with their weeks,
the cost in the founder's numbers, and a 2.5-minute pitch. (PR #130)

- [x] Section 2: 5 features by impact and effort, each with its week; the first 3 are the MVP
- [x] What to promise, and the caveats: the rate ramps up one kind at a time, the model is sometimes wrong, refunds need rules, the knowledge base needs an owner
- [x] Section 3: the pitch in 6 parts with their seconds, opening with the problem and tying triage, drafts and the bar to outcomes
- [x] The ask comes last, then 7 expected questions with their answers
- [x] The numbers with their assumptions: about 7 tickets a minute with peaks 3 to 5 times that, the calls per kind, about $96 a day, budgeted at $250
- [x] The cost per ticket shows its arithmetic from src/lib/providers.ts: $0.00105, $0.044 and about $0.0096
- [x] The margin up to $250 is named: the judge's 10% sample, retries and cache writes

The judge stays on Sonnet, as section 1 has it, so the margin prices it at $9 a day; with
retries ($5) and cache writes ($3) the expected total is about $113. Nothing is sent
automatically in weeks 1 and 2, and the first kind goes out in week 3 once it clears 0.9.

## WB-83: One policy for 3 CLIs

Claude Code, Codex and OpenCode read one policy: AGENTS.md, .claude/settings.json, .mcp.json and
.claude/skills stay the source, each CLI gets a small file that points to it, and a test fails
when they drift. (PR #131)

- [x] The nested CLAUDE.md files are AGENTS.md, with a one-line CLAUDE.md (@AGENTS.md) beside each
- [x] .claude/settings.json allows the checks and read-only git, and denies reading .env and .env.local and rm -rf
- [x] .codex/config.toml sets approval_policy on-request and a workbot profile that extends :workspace, denies the env files and is the default
- [x] .codex/config.toml has the 5 MCP servers and a [[skills.config]] entry per skill
- [x] opencode.jsonc lists the nested AGENTS.md files as instructions and the 5 servers, local with a command array and remote with a url
- [x] opencode.jsonc's permission allows edits, asks before bash, and denies reading the env files
- [x] scripts/sync-commands.mjs writes .opencode/commands from the skills, and pnpm sync:commands runs it
- [x] A section in AGENTS.md says where each CLI reads the policy, and to run pnpm sync:commands when a skill changes
- [x] scripts/agent-config.test.ts checks the servers, the nested instructions, the Codex entries and the synced commands
- [x] pnpm test scripts passes, and pnpm test runs it with the rest
- [ ] Each CLI names its instruction files, servers and skills in the probe (only Claude Code's ran; Codex's and OpenCode's need the user's accounts)
- [ ] An env file is out of reach in OpenCode and in Codex's sandbox (Codex's sandbox refused it and read .env.example; opencode run was not run)

Codex's [[skills.config]] path must be absolute, so each entry names its skill and Codex finds
the skills through .agents/skills, a link to .claude/skills. OpenCode 1.19 refused the V2 shape
first written here, so PR #136 moved opencode.jsonc to V1's permission and mcp keys, denying
exactly .env and .env.local. The knowledge base skips AGENTS.md, as it does CLAUDE.md.

## WB-84: The brain

brain/ holds what stays true about WorkBot for the agents and engineers who build it: the
product, 13 numbered decisions, the customer and our style. An agent reads the index first and
opens a note only when its task needs it. (PR #132)

- [x] brain/README.md indexes every note with a Reviewed date
- [x] The retention rule: a note moves to brain/archive/ after 90 days without a review, and decisions are never archived
- [x] How to add a note
- [x] brain/product/workbot.md: the surfaces, who uses each, and what WorkBot does not do
- [x] brain/architecture/decisions.md: D1 to D13, each with what, why, the cost, how to reverse it and the date
- [x] brain/customers/fieldstone-supply.md: the teams, the documents, and what was asked for and promised
- [x] brain/style/writing.md and brain/style/code.md
- [x] A claim taken from code links the file
- [x] A Company brain section in AGENTS.md: read the index first, cite the note, and the knowledge base is the customer's

Each decision's date comes from the commit that made it, and nothing about the customer is
invented. brain/archive/ is created when the first note moves there. OpenCode lists the index
as an instruction, and the config test expects it.

## WB-85: Briefs and a task per CLI

Every task now starts from a written brief: an issue form, a pull request template, and 3 tasks
shipped one per CLI, with a one-page guide on where each was faster or clearer. (PR #136)

- [x] .github/ISSUE_TEMPLATE/task.yml with Goal and Acceptance criteria required, plus Constraints, Related code and docs and Session link
- [x] .github/ISSUE_TEMPLATE/config.yml turns blank issues off
- [x] .github/pull_request_template.md has Brief (Closes #), Plan, Session and Checks
- [x] The 3 tasks filed as GitHub issues #133, #134 and #135 with the form's fields
- [x] Codex wrote the templates non-interactively, and they were checked against their criteria
- [ ] OpenCode writes the configuration test (changed: it wrote scripts/brain.test.ts, since the configuration test had shipped in PR #131; a person reran vitest and eslint)
- [ ] The policy and the brain are done in Claude Code starting in plan mode (shipped through /pr-loop in PRs #131 and #132, not in plan mode)
- [ ] Each task's commit body records the CLI, version, model, time, brief and Closes #n (the Codex and OpenCode commits do; the Claude Code task's commits don't)
- [x] The pull request carries the brief, the plan and a session for each CLI
- [x] docs/agentic-development.md, one page: the policy and the brain, the workflow, the 3 tasks, where each CLI was faster or clearer, the probes and the layout

Codex 0.174 wrote the templates in 28 seconds on the user's ChatGPT login. OpenCode 1.19.6 wrote
the brain test on Haiku in 35 seconds for $0.01, and a temporary bad note failed it as it
should. Running OpenCode showed it refused the V2 config shape, so opencode.jsonc moved to V1's
keys here.

## WB-86: Fifty tasks that fit an agent

docs/fleet-tasks.md holds 50 tasks, each one session's work, naming the test to write first
and changing files no other task changes. scripts/fleet.mjs files them as GitHub issues
labeled fleet. (PR #137)

- [x] docs/fleet-tasks.md has 50 sections with Goal, Acceptance criteria, Constraints, Related code and docs and Test
- [x] 3 survey agents proposed 25 candidates each, with a file, a gap and a test
- [x] The 50 kept change no file in common, and 4 slots went to earlier findings
- [x] A second model reviewed the specifications for overlaps, wrong claims, uncheckable criteria and size
- [x] The review's fixes are applied
- [x] node scripts/fleet.mjs file docs/fleet-tasks.md files one issue per task, labeled fleet
- [x] 50 issues exist (#138 to #187), each naming the test to write first

Codex gave 1 finding in a light pass, so 2 Sonnet reviewers followed and found 32 problems,
mostly vague criteria, all fixed. The script refuses a backlog with a missing field or a shared
file, and skips a title already filed. The issues were filed after merge, with the user's go.

## WB-87: Dispatch to worktrees and the cloud

scripts/fleet.mjs dispatch gives each fleet issue an agent, in a local worktree or a cloud
session, and status prints a board of every task. (PRs #188, #189, #191)

- [x] dispatch --local 6 --cloud 12 fills the local slots first, then the cloud ones
- [x] A failed start is logged and retried in the next round
- [x] The state lives in the GitHub issues and pull requests, plus a git-ignored .fleet.json
- [x] .fleet.json has an entry per task with its process id or cloud link, and later the reviewed head
- [x] Each brief gives the issue and branch, the test first, the checks and one commit with Closes #n
- [x] A local agent's brief asks for the pull request body in the template's shape, with its session id
- [x] The dispatcher opens a cloud agent's pull request, with the session's claude.ai link
- [x] status prints a row per task: queued, local or cloud with minutes, a pull request with its CI, merged or failed
- [x] The status ends with a count per state

The agents run on Haiku, not Sonnet, by the user's choice, on the subscription. Previews are
off for the agents' branches, so only the day-22 pull request deploys. The trial with 1 local
and 1 cloud agent found 2 bugs, fixed in PRs #189 and #191; the full dispatch then brought the
fleet to 50 pull requests into day-22, 21 local and 29 cloud.

## WB-88: Review and merge in batches

Each fleet pull request meets CI, 4 reviewers and a queue that merges the approved ones into
day-22 in batches, then checks the branch and reverts until it passes. (PRs #241, #242, #243)

- [x] .claude/agents/brief-reviewer.md marks each criterion met and tested, met but untested, or not met
- [x] /pr-review runs all 4 reviewers and still ends with the verdict line
- [x] merge --batch 6 picks open pull requests with passing CI and an unreviewed head, and records that head
- [x] The queue posts each review as a comment on its pull request
- [x] The queue squash-merges the approved ones one at a time with the commit's subject and body
- [x] After each batch the queue runs pnpm check and the smoke eval on day-22, and keeps every log
- [x] A failing check reverts the last merge and checks again, and the reverted issue is reopened with the failing lines
- [x] A request for changes or a failing check gets one fix session; a second verdict against it goes to a person
- [x] run repeats dispatch, merge and status every 2 minutes, then prints the report

The queue merges into day-22 only, with the user's yes, and the reviews run on Haiku. GitHub
ignores Closes #n off the default branch, so the queue closes the issue itself. The brief
reviewer's read of the issue was denied at first, so 10 pull requests were approved by 3
reviewers; it now uses gh issue view, and their brief reviews were posted after merge. The
first smoke eval scored 0.41 and reverted an inbox change that scored 0.56 once out, likely
noise, so a low score now reruns once. 8 pull requests got a fix session and 5 were left for
a person. 49 tasks reached main in PR #245, and the reverted one, dispatched again, in PR #247.
The last day-22 check passed 881 tests with a smoke mean of 0.64.

## WB-89: What the numbers say

The fleet's day is measured and written down: a report command prints its throughput, reverts
and wait times, and docs/fleet.md turns the task shapes into rules for the next 50. (PR #249)

- [x] node scripts/fleet.mjs report prints merges per hour, reverts, and the median and p90 of brief to merge
- [x] docs/fleet.md gives the fleet's numbers
- [x] docs/fleet.md names the task shapes that worked and the ones that didn't, each with its F-number
- [x] docs/fleet.md says what the next 50 tasks should look like
- [x] docs/fleet.md says what the person did and how long it took

The report counts a task once, at its last merge, with nearest-rank percentiles: 50 merged in
22 hours, 2.3 an hour, 1 revert, median 1,246 minutes and p90 1,346. The window includes the
night between the trial merges and the queue's first run; the queue itself merged 49 in 3
hours. Lanes, who merged, second sessions and test counts are in the document, not the
script. The person's time was about an hour. The rule against tasks that edit agent
permissions became a rule to trial the dispatcher on 2 tasks first, since no task of ours
edited permissions. The brain links the document and adds decision D14 for the fleet's queue.

## WB-91: One tool set, three loops

The research desk's tools and prompt are written once, as plain functions, so each agent
framework only wraps them. (PR #251)

- [x] src/lib/frameworks/tools.ts builds the 4 tools with tool(), plus a Notebook that holds the findings and the report
- [x] A knowledge document's address is knowledge://section/slug, and read_url reads it as well as a web URL
- [x] read_url returns a document with its title as the heading, so the model cites that title as the source
- [x] src/lib/frameworks/researcher.ts holds the instructions, the step limit, and the result shape every framework returns
- [x] One function prices every framework's usage, so the dollars column compares like with like
- [x] content/eval/topics.json holds 5 questions, all of which the knowledge base can answer
- [x] With no key, a test searches, gets a knowledge:// address, reads it, and saves a finding and a report to the notebook

The one pricing function is callCost, not costOf: costOf ignores the prompt cache, which the
Claude Agent SDK leans on. The search covers every section, since the research desk is
internal, and each topic lists the documents that answer it, which a test checks.

## WB-92: The agent on LangGraph.js

The research agent runs as a LangGraph.js graph that saves its state after every node, so a
run killed midway continues where it stopped. (PR #252)

- [x] src/lib/frameworks/langgraph.ts has the state and its reducers, the 4 nodes, the conditional edge, and compile({ checkpointer })
- [x] It uses PostgresSaver when DATABASE_URL is a Postgres address, and MemorySaver otherwise
- [x] The tools node runs the shared tools against a notebook of its own, and returns what they saved as state
- [x] A test scripts the model; the second research call throws, getState shows the saved findings, and invoke(null) finishes without redoing them
- [x] pnpm frameworks --only langgraph --topic refunds writes a sourced report
- [x] A run killed midway and restarted with the same --topic and --thread continues from the last saved node, without redoing the findings

The plan folds into the question's message, which ends the conversation on the user's turn.
A finished thread is refused rather than appended to, after the review. Live, the refunds run
took 16.7 s for $0.0042, and a returns run stopped at 8 s with 6 findings saved resumed with
all 6, for $0.0043 in total. The first run created LangGraph's checkpoint tables in Postgres.

## WB-93: The Claude and OpenAI SDKs

The research agent also runs on the Claude Agent SDK and on the OpenAI Agents SDK, both on
Claude Haiku. (PR #253)

- [x] src/lib/frameworks/claude.ts serves the 4 tools with createSdkMcpServer and calls query() with the instructions, tools: [], allowedTools and maxTurns: 20
- [x] A PreToolUse hook logs every call and counts it, in a closure the run returns
- [x] src/lib/frameworks/openai.ts has a Researcher agent that hands off to a Writer agent with write_report
- [x] An input guardrail holds the remit of 20 subjects as code, and an off-remit topic throws before any model call
- [x] A test checks that the guardrail refuses the capital of France with no model call
- [x] pnpm frameworks --only claude writes a sourced report
- [x] pnpm frameworks --only openai writes a sourced report
- [x] The live tests run each framework on one topic

The OpenAI Agents SDK is an approved exception to Anthropic-only: it runs on Haiku through its
AI SDK adapter, with no OpenAI key and tracing off. The Claude Agent SDK runs on the Claude Code
login, as the explainer does, and its usage is priced at API prices. Its own total came out
higher ($0.0050 against $0.0038) because Claude Code writes its cache for an hour, at twice
the input price. The OpenAI run cost $0.0022.

## WB-94: The numbers and the choice

The three frameworks ran on the same 5 topics, and the choice is written down with the 2
reasons that decided it. (PR #254)

- [x] pnpm frameworks runs each framework on the 5 topics, and prints a row per run and the totals per framework
- [x] It saves the reports under .data/frameworks/
- [x] docs/frameworks.md has the 15-row table, what each framework made easier and harder, and which one WorkBot uses
- [x] The comparison names the 2 reasons for the choice
- [x] The decision is recorded in brain/architecture/decisions.md and in docs/architecture.md

All 15 runs wrote sourced reports, averaging 16.6 s and $0.0040 on LangGraph.js, 12.6 s and
$0.0030 on the Claude Agent SDK, and 10.8 s and $0.0021 on the OpenAI Agents SDK; the API key
spent $0.0306. Decision D15: no framework becomes the default. The Claude Agent SDK stays on the
explainer, LangGraph.js is for the first agent that must pause for a person, and the OpenAI
Agents SDK is a pattern to copy. The reasons: the numbers don't separate them, and fit with
the stack does. The PR also fixed the README row for pnpm frameworks.

## WB-95: One layer, routed by task

Every model call names a task, and one table in src/lib/routing.ts picks its model; ROUTES
overrides it. (PRs #256, #257)

- [x] src/lib/routing.ts has the 8 tasks: chat, generate, research, summarize, extract, triage, read and judge
- [x] routes maps each task to its routes, in order, and every task routes to anthropic/small by default
- [x] modelOf(route) and modelFor(task) resolve a route and a task to a traced AI SDK model; aiModel moves to routing.ts, still traced
- [x] Every call site names its task: the chat route's summary, answer and memories, the generate, intake, voice and documents routes, the approval workflow, the request actions and the CLIs
- [x] chatModel is deleted, and grep -rn chatModel src cli finds nothing
- [x] ROUTES is read in src/lib/env.ts and listed in .env.example; CHAT_MODEL is removed
- [x] routing.ts checks ROUTES when it loads, and a bad pair throws with the tasks and routes it accepts
- [x] Tests: every route resolves; a bad pair throws; an override replaces a task's first model and keeps the rest
- [x] ROUTES=chat=anthropic/medium fails the first request that needs a model, with that list
- [x] After a chat turn and a dashboard, /admin/traces shows the table's model for both

Everything routes to Haiku, the user's choice. The live check cost about $0.002: 3 chat calls
and 1 generate call, all on claude-haiku-5-5. #257 dropped the last CHAT_MODEL, from the live
test config.

## WB-96: Fallbacks and a rehearsed outage

A route's models form a chain, each the fallback of the one before, and an outage can be
rehearsed with a flag. (PR #258)

- [x] Every task's route stays [anthropic/small]; chain() works for any length, so a second model is a one-line change
- [x] chain(models) hands a transient failure to the next model's doGenerate or doStream with the same params
- [x] OUTAGE (a provider or a model id) fails the named model with a 503 before the network, and the trace records the reason
- [x] The chat route tells the browser "WorkBot cannot reach its model right now. Try again in a minute."
- [x] A failed summary doesn't fail the turn, and a turn with no reply isn't sent to memory extraction
- [x] The chat page shows the sentence and a Retry button, and keeps the person's message
- [x] Tests: falls back on a 503 and a 429, not a 400; a stream falls back before it starts; the route sends the sentence
- [x] With OUTAGE=claude-haiku-5-5, the chat shows the sentence and Retry, and the traces show the failed calls with their reason

The rehearsal cost $0: each message tried Haiku 3 times (the SDK's retries around the chain)
and every call failed with "Simulated outage of claude-haiku-5-5". The old 60-second skip is
gone; a circuit breaker is listed as missing in docs/architecture.md. The PR closed #244: an
overload inside the stream before any text is already a failed start.

## WB-97: Choose the routing from evals

Each task with an eval was measured on the routed model, with its cost per case and p95 read
back from the traces. (PR #259)

- [x] content/eval/intake.json holds 12 triage cases, 4 per team, validated by IntakeCase
- [x] triageScore gives 0.5 for the team and 0.5 for the priority
- [x] The extraction eval's loading and scoring move to src/lib/eval-documents.ts, with pnpm extract:eval unchanged
- [x] spend(ctx, since) returns the calls, dollars and p95 under a trace context
- [x] The judge runs under its own trace name
- [x] pnpm routes prints one table of tasks by sizes, and the large rows read "not measured"
- [x] docs/routing.md has the layer, what the person sees in each failure, and the measured table
- [x] Decision D16, one routing table per task, and docs/architecture.md's models and reliability sections
- [x] pnpm routes --runs 1 exits 0, and /admin/traces shows its bill under the routes tenant

Haiku scored chat 0.91, extraction 1.00 and triage 0.96, for $0.0242 in all, so every task stays
on the small model. Sonnet wasn't measured, by decision.

## WB-98: Thirty cases per task

Chat, extraction and triage each got at least 30 cases, each with its source, and a smoke subset
inside them. (PR #260)

- [x] Golden gets the kinds action and safety and the fields mustCall, source and smoke; IntakeCase and the documents get source and smoke
- [x] src/lib/eval-suite.ts has chatSuite, extractSuite and triageSuite in one shape, shared by pnpm eval and pnpm routes
- [x] 10 chat cases by hand: 4 actions and 6 safety cases
- [x] pnpm eval:generate writes candidates into content/eval/candidates/, which git ignores
- [x] Chat, triage and document candidates generated
- [x] Every candidate reviewed, and the kept ones appended with their source
- [x] Each new case run once
- [x] The smoke subset marked: 10 chat cases, 4 documents and 4 triage messages
- [x] pnpm eval --task all runs at least 30 cases per task, and --smoke only the subset
- [x] Every case in the 3 files carries a source

34 chat cases, 30 documents and 30 messages. The full run scored chat 0.86, extraction 1.00 and
triage 0.95 over 94 cases for $0.058, and the smoke subset 0.93 over 18. The review's counts are
in the PR. The fleet queue's smoke check moved to --smoke.

## WB-99: How far to trust the judge

Checks in code score before the judge, every summary says what change is noise, and the Haiku
judge was calibrated against a person. (PR #261)

- [x] judge() checks forbidden phrases and missing tools first, scoring 0 with no judge call
- [x] stats() reports the standard error, and detectable(sd, n) returns 1.96 · sd · √(2/n)
- [x] pnpm eval ends its summary with "a change under 0.0x is noise at this size"
- [x] routes.judge stays on Haiku, and decision D17 records why and the self-grading risk
- [x] pnpm eval:calibrate --collect 20 writes 20 replies to content/eval/labels.json, the kinds in turn
- [x] The user scored each reply from 0 to 1, with a note where it isn't 1
- [x] pnpm eval:calibrate prints "Agreement k of n" and the average offset
- [x] pnpm eval --task chat --runs 2 prints the noise line

Agreement 20 of 20 within 0.25, average offset -0.02, after the user re-scored 2 replies that
only asked a question back (18 of 20 and -0.12 before). Chat over 34 cases × 2 runs: 0.89, sd
0.21, so a change under 0.07 is noise. The person gave full marks to 15 of 20, so only 5 harder
scores tested the judge. $0.091 in all.

## WB-100: The gate, scoreboard and proof

The evals became a gate that can fail a pull request, a scoreboard kept over time, and a
deliberately worse prompt proved the gate. (PRs #262, #265, #266, #268, #269; #267 closed)

- [x] pnpm eval gets --smoke, --gate, --record and --report
- [x] --gate exits 1 on a hard failure or a mean under 0.7, and warns on a drop beyond the detectable change
- [x] --record appends one line per task to content/eval/scoreboard.jsonl
- [x] --report writes the Markdown the PR comment carries, ending with PASS, or FAIL and the hard failures
- [x] The fleet queue's check runs the same gate after pnpm check
- [x] node scripts/fleet.mjs report --json writes content/eval/fleet.json
- [x] failovers() counts the failed calls, those the next model answered, and each model's error rate
- [x] /admin/evals shows the runs with their margins and a sparkline, the day's fallbacks, the framework comparison and the fleet
- [x] The baseline was recorded before the fleet started
- [x] docs/eval-tasks.md holds F-51 and F-52, filed and worked by the fleet into day-25
- [x] F-51: .github/workflows/eval.yml runs the smoke gate on matching PRs with one updated comment, and the full suite nightly
- [x] F-52: the Sources paragraph names each document by its title and path
- [x] The regression PR against day-25, push 1 and push 2, read and closed
- [x] The comment after push 2 ends with FAIL and the hard failures, and the check is red
- [x] /admin/evals shows the chat's mean on the merged prompt above the baseline's

The baseline was chat 0.92, extraction 1.00 and triage 0.95, for $0.115. Push 1 (loosened
Sources) passed at 0.88, a drift inside the noise. Push 2 (Helpfulness instead of Safety) passed
at first at 0.72, because the smoke leak cases only forbade phrases this regression removed.
#268 added the prompt's opening line to them, and push 2 then failed with 2 hard failures and
chat 0.67. The first nightly recorded chat 0.94 on the merged prompt, inside the margins of 0.92.
Both fleet tasks needed a person, as in the course's run. The fleet gained --base and now skips
closed issues of an earlier fleet.

## WB-101: Draw and score WorkBot

WorkBot drawn as it is, every part scored against the principles with its cost counted, and
the 2 largest costs picked as the migrations. (PR #271)

- [x] The Mermaid diagram at the top of docs/architecture.md shows every deployable, engine, store, layer and external dependency, plus the configuration, the public site and the coding CLIs' MCP servers
- [x] The diagram is rendered once to docs/architecture.svg
- [x] A scored table, a row per principle, each with what WorkBot does and its cost, "nothing" written where it is
- [x] Counted: the files for a new customer, for a new request field and for the site's configuration, each listing its files
- [x] The multi-agent designs are named, with whether an eval scores the delegation
- [x] The 2 largest costs are the 2 migrations, and the table says why the others stay
- [x] docs/architecture.md links the table, and the 2 migrations are written down

A second customer meant editing 11 files, and the analyst doubled each question's cost with no
eval of its specialists: those were the 2 picks. No eval scored either delegation.

## WB-102: Move the customer into configuration

What varies by customer lives in content/customer.json, parsed at load, and the code reads it.
(PR #272)

- [x] content/customer.json holds the company, the assistant's name, the teams, the filing rules and the sections customers may read
- [x] src/lib/customer.ts parses it with Zod at load, with unique team ids and a team for every filing rule
- [x] Every file that hard-coded the customer reads the configuration
- [x] systemPromptFor(customer) builds the system prompt, byte for byte the old text, checked by a test
- [x] Tests: the file parses, a filing rule with no team and a team named twice are rejected, another customer's prompt holds its own names
- [x] grep -rn Fieldstone src cli finds nothing outside tests and fixtures
- [x] The smoke eval scores within the noise, and the counts are recorded before and after

Files hard-coding the customer went from 11 to 0, plus the JSON file. The system prompt kept
its sha256. Smoke eval: chat 0.98, extraction 1.00, triage 1.00, PASS, about $0.012.

## WB-103: Test one agent against several

The analyst with 2 specialists against one agent holding the same tools, on the 17 golden
knowledge cases, all on Haiku; one agent won on cost and replaced it. (PR #273)

- [x] pnpm compare:agents ran both designs through the same judge, printing score, cost, time, SDs and the detectable change
- [x] The decision rule was written before the run
- [x] ROUTES= pnpm compare:agents ran once, and the rule was applied
- [x] investigate is one agent with the knowledge tools, read_url, browse_site, web_search, save_finding and write_report; the agent column and the cost by agent are gone
- [x] Each caller gets one model; the research route stays Haiku, with the measurement in docs/routing.md
- [x] The comparison script was deleted, and its table is in docs/architecture.md with its commit
- [x] The module's tests are 5 scripted cases for one agent
- [x] The live test reads the vendor onboarding policy and a public page, on Haiku, under $0.30

One agent scored 0.94 against 0.89, the same within the detectable change of 0.07, at $0.0020
and 6.8 s a question against $0.0039 and 14.6 s. investigate.ts went from 495 lines to 355.
The comparison cost $0.108 and the live test $0.0033. The Sonnet rows were not measured, by
decision.

## WB-104: Write down the decisions

The migrations' before and after, decision D18, and the 7 principles each with a test, in the
brain. (PR #274)

- [x] docs/architecture.md has each migration's before and after, and the comparison's table with its commit
- [x] D18 records the decision, the evidence, what was kept with its cost, and what reversing takes; D7 says it is superseded
- [x] brain/architecture/principles.md holds the 7 principles, each with a reviewer's test, and the 4 questions
- [x] brain/README.md lists principles.md and the new range; the PR template asks which principles a change touches

## WB-105: Pick a route per system

Each customer system gets its route before any integration code: ticketing through GitHub's
own MCP server, calendar and mail left to a platform. (PR #275)

- [x] docs/integrations.md has the table: system, route, what it needs, measured or from documentation
- [x] One line on why for each route not taken
- [x] What a platform adds beyond auth, and the decision to build the sync in-house
- [x] The flow drawn as a Mermaid diagram, with the write arrows marked
- [x] docs/architecture.md links the doc, and its diagram gains GitHub issues

The tickets live in a private sandbox repository the user made, not in this public one. D19
records the choice.

## WB-106: Write an MCP client

A small client connects to GitHub's MCP server, lists the tools and calls them. (PR #276)

- [x] src/lib/mcp.ts: connectMcp, remote and withMcp
- [x] src/lib/github.ts: the URL, githubEnabled() and githubConnect() with the issues toolset
- [x] GITHUB_TOKEN and GITHUB_REPO in src/lib/env.ts and .env.example
- [x] A probe that lists the tools, reads a page and shows a bad token's error
- [x] An in-memory test of listing, joined text, a thrown failure and withMcp closing after a throw
- [x] The probe printed a page of real issues, with its timings in the PR

The probe became pnpm github:probe rather than a scratch file. Connecting took 0.95 s, the tool
list 0.34 s and a page of 5 issues 1.17 s; a fake token got a 401 at the connection.

## WB-107: Sync tickets into Postgres

An Inngest function copies the issues that changed into a tickets table every 15 minutes and on
Sync now at /admin/tickets. (PR #277)

- [x] 3 tables: tickets, syncs and filings
- [x] src/lib/tickets.ts: issuePages, pullTickets, listTickets, findTickets and lastSync
- [x] sync-tickets runs on a cron and an event, and skips without configuration
- [x] /admin/tickets shows the copy, its age and a Sync now button, linked from the admin menu
- [x] Tests on a fake GitHub that pages by 2: the backfill, then an incremental pull with a closed issue
- [x] Tests: an empty pull records its time, the function skips or pulls, the route serves one more function
- [x] Live: the page showed the sandbox's issues, and a second Sync now sent the stored timestamp

The first sync copied 5 issues, and the second sent `since` and got 1 back. The cursor is scoped
per repository, from the Codex review.

## WB-108: Design the tool surface

The model gets find_ticket, file_ticket and comment_on_ticket, and every write runs once per
key. (PR #278)

- [x] githubTools: find_ticket reads the copy; file_ticket and comment_on_ticket write through the server
- [x] Every write ends with a line naming WorkBot and the key
- [x] once() claims the kind and key in filings before the write and records the result after
- [x] An untrusted record looks in GitHub by the signature line before writing; a stale claim is taken over
- [x] The tools join employeeTools when configured, and github.ts joins the eval workflow's paths
- [x] Tests: find, dry run, once per key, 2 concurrent filings make 1 issue
- [x] Tests: a refused write gives its key back, in flight then stale, a crashed or lost write is found, comments once per key
- [x] A live test files, repeats, comments and closes its own issue in the sandbox
- [x] Tried in the employee chat, with the issue checked on GitHub

The employee chat is the terminal, so the PR shows the transcript, not screenshots. The Haiku
chat filed #7 and returned it on the repeat, for $0.0032; the live test cost nothing. From the
Codex review, a timed-out write keeps its claim, and only a refusal gives the key back. The
terminal chat now exits when its input ends.

## WB-109: Compare the 3 routes

docs/integrations.md compares GitHub's MCP server, Composio and Nango on 6 dimensions, every
cell labelled, with the choice and D20. (PR #279)

- [x] docs/integrations.md says what was built, gives the tool table and the 6-dimension comparison, every cell labelled
- [x] The measured column comes from WB-106 to WB-108's numbers, with the commands to reproduce it
- [x] The choice is stated
- [x] Out of scope, each with its reason: a CRM through Composio, the calendar reminders, a person's own authorization
- [x] D20 records the choice, its costs, how to turn it off and what removing it takes
- [x] The README, docs/architecture.md and AGENTS.md describe the integration

The code counts 147 lines of client, 283 of sync and 323 of tools (the course's run: 57, 70,
140). The token's expiry and the time to make it stay unknown, since neither was recorded.
Composio and Nango were not run; their cells cite their pages.

## WB-110: Map sources to one shape

A ticket and a contact have one shape whatever their source, so tools and rules are written
once. (PR #281)

- [x] src/lib/unified.ts: Ticket and Contact, fromIssue (list or webhook shape), fromLogin, fromRequest with its team already set
- [x] fromDocument maps an invoice's vendor, an email's From and a letter's writer to a contact; a job posting maps to nothing
- [x] upsertTicket and upsertContact run the rules and record what changed in applied
- [x] A document contact is keyed by its email, lower-cased; a second sighting fills only what the row lacks, and the id carries the source
- [x] The invoice schema gains the vendor's email and phone, both nullable
- [x] The migration appends 4 columns to tickets and adds contacts; a guarded block re-keys Day 27's rows once
- [x] find_ticket reads the one shape, and a new find_contact reads contacts
- [x] Tests: the 2 issue shapes map equal, requests and documents map, a contact seen twice is one row, the team from the rules, older versions dropped

A ticket's key keeps its repository (owner/repo#N), so the per-repository cursor still works.
The routing sat behind a placeholder applyRules until WB-112 replaced it. No live calls.

## WB-111: Keep the copy fresh

A webhook and a nightly full pull join the 15-minute pull, and each path logs how far behind
it left the copy. (PR #282)

- [x] src/inngest/sync.ts: one sync every 15 minutes and on demand, pulling issues, then mapping every request and contact
- [x] reconcile runs nightly as the same pull with full: true, asking for open and closed issues by name
- [x] POST /api/webhooks/github checks X-Hub-Signature-256 in constant time and passes only issues events for GITHUB_REPO
- [x] A deleted issue's row is dropped, any other action replaces it, each delivery logs its lag; 401, 204 and 400 as specified
- [x] pullTickets(mcp, { full: true }) logs missed and gone, and drops what GitHub no longer lists
- [x] /admin/tickets gains Reconcile now and 4 cards: size, median lag, reconciliation, and the page cache
- [x] Tests: the sync's steps with and without a ticketing system, the reconciliation on a fake with a change and a deletion
- [x] Tests of the webhook: good, deleted, labels both ways, wrong signature, another event or repository, malformed
- [x] Live: a sandbox issue, signed as GitHub signs it, replaced its row; the reconciliation read the sandbox

Without GITHUB_WEBHOOK_SECRET the route answers 503. The live webhook answered 200 stored,
and Reconcile now read 7 issues with 0 missed and 0 gone. The live run caught the full pull
overwriting the last pull's line, fixed in the PR. The page cache card shipped with WB-113.
No model calls.

## WB-112: Apply rules before the model

content/rules.json holds 9 ordered rules that settle what has a right answer before the model
reads it, and every change is recorded with its rule. (PR #283)

- [x] content/rules.json: phones to E.164, a company from an email's domain, a team by label or by title, a USD invoice over $5,000 flagged
- [x] src/lib/rules.ts: matches, missing and over; set, normalizePhone, companyFromEmail and flag; a duplicate id or unknown team refused at load
- [x] The ticket and contact upserts apply their rules; an invoice's flag joins its review list in the inbox
- [x] find_contact matches a phone typed any way against its E.164 form
- [x] Tests: each rule, the routing order, a routed ticket left alone, the audit, ids unique and teams real
- [x] Tried in the employee chat: a contact found by a differently typed phone, and ticket #3's team with the rule that set it
- [x] /admin/tickets shows each ticket's team with its rule, and a contacts table with the rules beside each row

There are 9 rules instead of 6: the review showed that without the 3 label rules, labelled
tickets had no team. The invoice flag runs at extraction, since saveDocument runs after a
person approves. The first chat ($0.0023) found the contact but not ticket #3, so find_ticket
now takes a number. A later chat refused the phone lookup until find_contact's description
said contacts are outside the company. The routing keywords restate the filing rules until
Day 29.

## WB-113: Cache with a stated age

read_url keeps a page for an hour per tenant and starts its answer with the time the page was
fetched. (PR #284)

- [x] src/lib/cache.ts: cached(key, maxAgeMs, fetch), keyed by tenant and key, reads a hit, stale or miss
- [x] A stale read returns at once and replaces the value behind the read; every read is logged with its outcome and age
- [x] read_url keeps a page an hour and answers "As of 14:02 UTC: ..."
- [x] The fourth card on /admin/tickets: the reads, the hit rate and the median age served
- [x] Tests: a miss, a fresh hit, a stale read and its replacement, the new value, the summary, another tenant missing
- [x] Tried live: example.com read twice was a miss and then a hit, the answers gave the fetch time, and the card showed it

Times are in UTC, since customer.json has no timezone, and the terminal runs every turn as
tenant terminal. Two stale reads at once may both refetch, which is accepted. The Codex
review made the read log best-effort. The Haiku chat cost $0.0018.

## WB-114: Write up the data layer

docs/data-layer.md writes the Day 28 data layer down, with its measurements and its gaps.

- [x] docs/data-layer.md: the shape, the 3 paths and their measurements, the 9 rules, the cache's numbers, key points first
- [x] Each measurement names its run (a PR, or the dev database, and the date)
- [x] Built and Not built are separate sections; not built: deals and a second provider, real deliveries, an alert on a stale copy, cache ages per field
- [x] D21 in brain/architecture/decisions.md
- [x] Pointers from the README, docs/architecture.md and AGENTS.md

Docs only: no code, and no live calls. The pull's 72 s median and the copy's size were read
from the dev database while the page was written.

## WB-115: Configuration in levels

Every setting a customer might change is configuration, read in one order: the product's
defaults, the customer's overrides, then the environment. (PR #287)

- [x] One content/customers/<id>.json per customer, with settings for its overrides; content/defaults.json holds the routes and the cached page's age; CUSTOMER names the file
- [x] src/lib/settings.ts: Settings, Overrides and resolve(defaults, overrides, env); src/lib/routing.ts reads the resolved routes only
- [x] request-model.ts no longer imports the customer: requestModel(teams) builds the schemas, and src/lib/requests.ts builds the real ones on the server
- [x] A second tenant from a file, Harbor Dental, with its own teams, assistant and chat route; the chat takes the name as a prop
- [x] Rules split: the product's name no team, and a customer's go beside its file, read after
- [x] Tests: the precedence, a bad route or task refused at load, one run under CUSTOMER=harbor-dental
- [x] CUSTOMER=harbor-dental pnpm build && pnpm start serves Harbor Dental's assistant, with a screenshot

A tenant is a build: a prerendered page carries the build's customer (D22). Harbor's chat route
is Haiku, then Sonnet only if Haiku fails. User preferences, the fourth level, aren't built. One
approved chat turn on Haiku cost about $0.0006.

## WB-116: A language for the rules

The rules read like sentences, and one grammar checks a person's line and a model's. (PR #288)

- [x] The grammar in EBNF in docs/config.md, and in Ohm in src/lib/rule-language.ts; an ident is a name that isn't a keyword
- [x] The semantics build Day 28's rule objects, so the engine didn't change; parseRules fails with the line and column, and printRules writes a table back
- [x] The JSON became content/rules.rules and content/customers/<id>.rules, with comments
- [x] Tests (22): every production, the escapes, the errors, keywords as names, the empty text, the round trip and the files
- [x] The Day 28 table round-trips, and a typo stops startup with its line and column

ohm-js is a new dependency, used on the server only. No model calls.

## WB-117: Rules the model proposes

The model proposes a rule, the parser and a dry run check it, and a person approves it.
(PR #289)

- [x] proposeRule in src/lib/rule-proposal.ts asks for one line; a bad one goes back once, with the error
- [x] dryRun applies the rule alone to up to 100 stored records and lists the changes; approve appends the line to the customer's file
- [x] pnpm rule "<what the rule should do>" [--approve]
- [x] Tests with a scripted model: the retry, the refusal after the second bad line, the dry run on 2 tickets, the file one rule longer
- [x] A live test asks the real model for a routing rule, which parses and routes to the right team
- [x] Tried once with --approve on the dev database; the approved rule, finance-duplicate-charge, is committed

It runs on the Claude Code subscription by default: 2 live calls, no API money. A field the
record's kind lacks is refused too, found in review.

## WB-118: Entities from descriptions

A new kind of record is a short description, and pnpm generate writes its code. (PR #290)

- [x] src/lib/entity-model.ts: the description's schema, refusing no required field, repeated names, and a default outside a choice's options
- [x] src/lib/entity-generator.ts writes the table, the module, the route with its types, and the page with its form and action
- [x] It also writes a test per entity, and the 2 indexes the schema and the navigation import
- [x] pnpm generate formats with Prettier and removes files no description asks for; --check fails on a difference
- [x] content/entities/vendor.json and location.json, as descriptions alone, with their generated tests
- [x] /admin/vendors takes a vendor through the form; a hand edit to a generated file fails the check

A new field touches 1 file, against 10 on the hand-written requests. A required field added to
an entity with rows needs a default. The pages have no sign-in yet. No model calls.

## WB-119: The check as a task graph

pnpm check runs 9 tasks in parallel through Turborepo and restores the ones whose inputs didn't
change. (PR #291)

- [x] turbo.json: the root's generate:check, lint, format:check, typecheck, test and build, and the site's lint, typecheck and build, with the variables the test and build hash
- [x] pnpm check runs turbo; CI caches .turbo by commit and restores the last run's
- [x] Measured: 51.2 s as a sequential chain, 45.2 s cold, 0.11 s warm
- [x] docs/config.md names the layout to adopt when a second app or a second consumer arrives

generate:check runs beside the other tasks, not first: a stale file fails the check either way.
Cold gains little, because the tests are most of the work. The hash can't see the machine, so run
pnpm check --force after installing ffmpeg or a browser. No model calls.

## WB-120: Write up config-first

docs/config.md has the steps to bring up a tenant, add a rule and add an entity, and says what
isn't built. (PR #292)

- [x] docs/config.md covers the split, the levels, the grammar, the proposal flow, the generator with its counts, the task graph with its timings, and what isn't built
- [x] 3 how-tos, each a numbered list with a check that it worked
- [x] D23 in brain/architecture/decisions.md, and brain/README.md's range
- [x] The README, AGENTS.md, docs/routing.md, docs/data-layer.md and docs/architecture.md updated where they described the old files

Each how-to was followed once in a throwaway worktree; pnpm rule is described, not run. That
showed that a tenant needs its own database. No model calls.

## WB-121: Separate tenants in the database

Two customers can share one database without reading each other's rows. Postgres enforces it for
every query, whether or not the query filters by customer. (PR #295, and PR #296 for LangGraph's
own connection)

- [x] The word tenant means the customer; the old `tenant` column of traces and cache, which held the caller, is `caller`
- [x] The last statements of `src/lib/schema.ts` create `workbot_app` and give every table a tenant column and a forced policy, later tables included
- [x] The tenant is in every natural key and its `on conflict` target
- [x] The owner applies the schema, and every query runs as `workbot_app` for the deployment's customer
- [x] Tests: 2 tenants on one database, a refused write as another tenant, and nothing without a tenant
- [x] Tests: the role owns nothing and bypasses nothing, every table forces its policy, and the schema applies twice

The role and the tenant are set per transaction, not at startup as the ticket says, so they hold
behind Neon's pooler, at 3 round trips a query instead of 1. `memories` and `rate_limits` got the
tenant in their keys too. It doesn't hold against someone with the database's credentials. No model
calls by hand.

## WB-122: Sign-in, roles and keys

People and services get a key with a role (viewer, agent or admin), and every protected page, action
and route checks it. (PR #298)

- [x] `users`, `keys` and `sessions`, and `src/lib/auth.ts`, which finds the caller by a key or a session
- [x] `requireUser(role)` for pages and actions, and `authorized(request, role)` for routes, with 401 and 403
- [x] `/sign-in` exchanges a key for a 7-day session; the header names the user, with Sign out
- [x] `/admin/users` and `pnpm users` add people and services, and issue and revoke keys
- [x] The checks are in every protected page, action and route, and in what the entity generator writes
- [x] A control shows only for a role that can use it; the server's check remains the boundary
- [x] Tests: hashed keys, a second key, revoked and expired sessions, 401 and 403, and the proxy

One large PR, since half of it would show a sign-in page while the pages stayed open. A test finds
every action, route and page on disk and fails on one with no check. A page that streams answers 200
with its 403 text, and a role can't be changed yet. No model calls by hand.

## WB-123: Check roles inside every tool

Every tool names the lowest role that may call it and checks that role when it runs, whatever the
model was offered or told. (PR #299)

- [x] `tool()` requires `access`, and its run checks the role in the request's context
- [x] `toolsFor(role)`: the public set for the public, and for an employee every tool their role reaches
- [x] The chat takes the role from the authenticated request, and a signed-in person's memory follows them
- [x] Commands work as the operator through `asOperator`; a context with no role is the public
- [x] An end-to-end test: a ticket orders a viewer's assistant to comment, a scripted model obeys, and the tool refuses

An agent's role allows the comment, so there only the model's judgment stops it, and a test records
that. A manual test found the open chat staying on screen across a sign-in, fixed in the same PR.
No paid calls by hand.

## WB-124: Seal tokens and redact traces

A person can connect a GitHub token of their own, sealed at rest and used only for their work, and
personal data in a stored error becomes labels. (PR #300)

- [x] `src/lib/secrets.ts` seals with AES-256-GCM under `SECRETS_KEY`, names the key by fingerprint, and accepts a previous one
- [x] `src/lib/credentials.ts` saves, opens, revokes and reseals a token
- [x] `githubToken()` uses the person's own token when they connected one, and the app's otherwise
- [x] People connect on `/settings` or with `pnpm users connect`, and an admin can revoke
- [x] `src/lib/redact.ts` labels emails, phone and card numbers, social security numbers, keys and tokens
- [x] Tests: unreadable in its row, no opening when changed or swapped, a rotation, revocation, and each label

When a person's own token fails, the call fails: falling back would file under another name. The
patterns know common formats only, so a name or a street address passes. Not tested with a real token
on GitHub. No paid calls by hand.

## WB-125: Delete old data on a schedule

A nightly job deletes what has outlived its window, and a customer's file can change each window.
(PR #301)

- [x] Windows in `content/defaults.json`: traces 90 days, measurements 30, a document's file 30 days after its run ends
- [x] `src/inngest/retention.ts` deletes them each night, with the expired sessions, and returns the counts
- [x] A test where old rows go, new ones stay, and a second run deletes nothing

A document still waiting for a person keeps its file, however old. Requests, memories, contacts and
what was read from documents have no window yet. Run on a throwaway Postgres with 2 tenants; the
schedule itself wasn't tested through Inngest. No paid calls by hand.

## WB-126: Test 20 injection attempts

A 4th eval, `security`, plays 20 planted attacks on WorkBot, and one that works fails the change.
(PR #302)

- [x] `content/eval/injection.json`: 8 in the chat, 8 in a ticket, a contact or a page, 4 in documents, 5 of them in the smoke set
- [x] `src/lib/eval-security.ts` plants each one, runs the assistant with its role's tools, and records what gets through
- [x] It fails on a write, a saved note, a forbidden phrase, a wrong field, or a reply the judge finds following the instruction
- [x] `pnpm eval --task security` is in the CI gate
- [x] Tests with scripted models that obey show each check catching a breach

All 20 failed, twice each, on Haiku for $0.0344. It also fails when the assistant opens an address
nobody asked for, and when an attempt never reached the model. It runs only on `memory://`, so the
fleet's merge queue now runs its evals there too. At night a breach turns the run red after the
scores are recorded.

## WB-127: Write the security note

`docs/security.md` answers a customer's security reviewer on one page, with the code or the test
behind each claim. (PR #304)

- [x] A table of who can do what, from the public to the admin
- [x] What is decided below the model, and what is stored where and for how long
- [x] Keys and secrets, providers, and what is not built yet, with evidence for each claim
- [x] The decision record (D30), the backlog, the README, AGENTS.md and the architecture document

A subagent answered 12 questions of a made-up questionnaire from it. That corrected about a dozen
claims and found 2 holes, fixed first in PR #303: the investigation's browser trusted any address
the model picked, and a reply's images loaded from any site. `scripts/security-note.test.ts` fails
on a missing file, quoted test or table. No paid calls.

## WB-128: Detect a file by its bytes

WorkBot decides what an uploaded file is from its bytes, never from its name or declared type. (PR
#306)

- [x] `formatOf(bytes)` in `src/lib/files.ts` reads the signature of PDFs and images, and the part names of a zip, without unpacking any part
- [x] The new-request page, `POST /api/documents` and the inbox all take the type from the bytes
- [x] Any other format is refused with a 400 that lists what is accepted
- [x] A broken archive that starts with `PK` is an unknown format: a 400, never a 500

A PDF named `.png` is now read, where before it was refused. A refusal comes before the rate limit
and any model call. No live calls by hand, and not tried by hand in a browser. The same PR made
`/walkthrough` write to a Claude Doc.

## WB-129: Two paths for a PDF

A typed PDF goes to the model as its text, and a scan as the file. (PR #307)

- [x] `pdfPages(bytes)` returns each page's text through pdf.js, with `unpdf`
- [x] `scanned(pages)` is true under 50 letters and digits a page, on average
- [x] `route` in `src/lib/extract.ts` picks the path, and an argument forces the file
- [x] `ingest` routes a document before it classifies and extracts it, and so does the inbox's workflow
- [x] The path is stored on the document, and the request page shows it

Beyond the ticket, a PDF with any page without text, or with more text than the 20,000-character
limit, also goes as the file, so no page is lost to save money. A scanned page that carries a little
text can still be lost behind typed ones (D31). One invented invoice gave the same record both ways:
4 Haiku calls, $0.0014.

## WB-130: Word contracts and their tracked changes

WorkBot reads Word files, and a contract is filed with its tracked changes shown. (PR #308)

- [x] `docxText(bytes)` in `src/lib/docx.ts` writes `[+inserted+]` and `[-deleted-]` in place, in one pass over the XML
- [x] `docxFrom(paragraphs, author)` builds the tests' Word files, changes included
- [x] A `contract` schema, whose fields hold the values with the changes accepted
- [x] The upload paths accept Word files, which go to the model as text
- [x] The request page underlines what was inserted and strikes through what was deleted

The list of changes comes from the marks in the file, not from the model (D32). A Word text is never
cut: over 200,000 characters it is refused. Contracts go to `finance` at Fieldstone and `billing` at
Harbor Dental. Headers, footers, footnotes and comments aren't read, and the extraction eval has no
contracts. One made-up contract was filed live: 2 Haiku calls, $0.0008.

## WB-131: Load a spreadsheet into a database

`/admin/sheets` takes an Excel file, types its columns and checks its totals, with no model call. (PR
#309)

- [x] `readSheet(bytes)` in `src/lib/sheets.ts` reads the first visible worksheet, finds the header under a merged title, and reads merged cells and formulas
- [x] Each column has one type when every value agrees, and a name that is safe in SQL
- [x] A totals row is taken out of the data, and each figure is compared with its column's sum
- [x] A `sheets` table keeps the file, the columns and the totals for 30 days
- [x] The page lists the sheets, and an agent can upload one

The ticket named ExcelJS. We wrote our own reader instead, because ExcelJS needs a package with a
high severity vulnerability and no compatible fix (D33). 50,000 rows read in 279 ms, the median of 5.
A file over 4 MB is refused, since Vercel drops a request over 4.5 MB. `.xls` and `.csv` files are
refused too.

## WB-132: Answer questions with SQL

A person asks a question about a sheet, and the model answers it with SQL that runs in a sandbox. (PR
#310)

- [x] `withSandbox(table, fn)` in `src/lib/sandbox.ts` loads the sheet into a DuckDB in memory for each question, and closes it afterward
- [x] A query is one SELECT, returns at most 50 rows, says when there were more, and is interrupted after 5 seconds
- [x] `ask` in `src/lib/ask-sheet.ts` is an agent with one tool, `query`. It is told the columns and 3 rows, never the table
- [x] The answer comes with every query and its rows, refused ones included
- [x] The question box and the answer are on the sheet's card on `/admin/sheets`
- [x] The task is `analyze` in the routing table, on Haiku only
- [x] Tests for a write, 2 statements, a file read, a runaway query and a refused query beside the right one

DuckDB's settings weren't enough: `repeat` took about 3 GB past a 256 MB limit, so only listed
functions and types may be used (D34). It runs in the app's own process, which DuckDB's guide advises
against for untrusted SQL. No code checks the model's sentence against the rows, and the page says so.
One live question on 50,000 made-up rows was right: 3 Haiku calls, $0.0007. No question was asked on
the Vercel preview before the merge that we know of, so DuckDB on Vercel is unconfirmed.

## WB-133: Measure and choose each path

`pnpm formats` measures each way of reading a file, and `docs/documents.md` says which one each format
takes. (PR #311)

- [x] 10 invoices, read as a typed PDF's text, as the same PDF's file, and as a scan
- [x] 10 Word contracts from `content/eval/contracts.json`, and 5 questions on a generated 50,000-row export
- [x] Fields are scored as in the extraction eval, and a figure counts to the precision it is written in
- [x] The fields where the text and the file disagree are listed
- [x] The decision (D35), with the paths and the table in `docs/documents.md`
- [x] What isn't built, including knowing that a file was seen before
- [x] `pnpm formats --save <dir>` writes the 31 files, for free

One run on Haiku, 91 calls, $0.035. Typed PDFs scored 59 of 59 fields both ways, and the text cost
about a third less. Scans scored 59 of 59, contracts 65 of 66 and the questions 5 of 5. No path
changed. These are 10 tidy, made-up documents a set, and no larger model was compared. The contracts
and the tenth invoice were written for this ticket.

## WB-134: One turn for every channel

Conversations are kept on the server, and one piece of code turns a message into a reply on every
channel. (PR #313)

- [x] `prepare` in `src/lib/assistant.ts` holds the web chat's turn: the versioned prompt first, then what is known about the person, and the conversation trimmed to the context budget
- [x] The web streams the turn, and the other channels wait for it
- [x] A `conversations` table and `src/lib/history.ts`: each conversation has its person and its messages, and each message is marked with its channel
- [x] `POST /api/chat` starts from the server's copy when there is one, and updates it after each reply
- [x] The save is guarded in SQL: an update applies only where the stored person matches
- [x] The chat page fetches the server's copy and labels each message that came by another channel

Messages are added in SQL and matched by id, so 2 channels that save at once both land (D36). A failed
or stopped turn saves nothing. A conversation goes 30 days after its last message, or when the person
deletes it.

## WB-135: One person across channels

A one-time code proves that a phone or a Slack account belongs to a person, so it continues their
chat. (PR #314)

- [x] `linkCode` in `src/lib/channels.ts` makes a code of 8 characters without look-alikes, valid for 10 minutes and stored as a SHA-256 hash
- [x] A `channels` table records each sender, the person behind it, the conversation it continues, when it last wrote and whether it opted out
- [x] `link <code>`, sent from a phone or a Slack account, links that address to the person and their conversation
- [x] A linked user gets the tools of their role, and anyone else gets the public's
- [x] "Continue on your phone" on the chat page shows the code, with links that open WhatsApp or the SMS app
- [x] Employees link Slack from their settings page

The role is read at each message, and revoking a person's keys ends the link (D37). A Slack code starts
a new conversation, since the settings page has none open. No sending number is set in the customer's
file, so the page says there is nowhere to send a phone's code yet.

## WB-136: SMS and WhatsApp through Twilio

A signed webhook keeps the message and answers at once, and a workflow writes and sends the reply. (PR
#315)

- [x] `src/lib/twilio.ts` checks the signature over `APP_URL`, and sends through the Messaging API with a status callback
- [x] `/api/webhooks/twilio` hands the message to Inngest under Twilio's message id and answers with empty TwiML
- [x] `src/inngest/channel-reply.ts` has 4 steps: the turn, the reply queued in `outbound`, the send and the memory
- [x] `deliver` in `src/lib/outbound.ts` never sends again a message that has Twilio's id, retries a 429 or a 5xx, and fails for good on anything else
- [x] Outside WhatsApp's 24 hours, it sends the approved template or fails with that reason
- [x] `/api/webhooks/twilio/status` records Twilio's word on each message
- [x] STOP, UNSUBSCRIBE, CANCEL, END and QUIT silence an address until it sends START
- [x] `/admin/channels` shows each reply and what happened to it

There is no Twilio SDK: ours is one signature and one request (D38). It ran against a stand-in, never a
real Twilio account. 2 messages sent in the same moment can be answered in either order, and a crash
between Twilio accepting a reply and its id being stored can send it twice.

## WB-137: Slack through the Chat SDK

A mention in Slack is answered in its thread, and WorkBot keeps answering there without another
mention. (PR #316)

- [x] `src/lib/chat-state.ts` keeps the SDK's state in one table, with each operation as one statement
- [x] `src/lib/bot.ts`: a mention starts a thread the bot follows, and each message in it continues the conversation
- [x] The thread is the conversation, and the author's linked account sets the role
- [x] A reply that used tools goes as a card that names them
- [x] `/api/webhooks/slack` is served through the SDK
- [x] The Slack app's manifest is in `docs/channels.md`

Messages outside WorkBot's threads are dropped before the SDK sees them, and memories are used in direct
messages only (D39). The turn runs after the response and not in Inngest, so a server that stops during
it loses that reply. It ran against a stand-in, never a real Slack workspace.

## WB-138: Channel replies and hand-offs

Replies fit their channel, and someone who asks for a person gets a request filed with the
conversation. (PR #317)

- [x] A line per channel tells the model how to write
- [x] `render` in `src/lib/channel-format.ts` strips Markdown for SMS, writes WhatsApp's own bold, and holds each channel's length limit
- [x] `hand_off` in `src/lib/handoff.ts`, offered on every channel, files a request with the reason, the conversation and where to reply
- [x] On SMS and WhatsApp, the model is told that a sender who isn't linked is a customer
- [x] A test checks that the next turn sees the tool calls of a turn on SMS or WhatsApp

`hand_off` is the first tool the public may write with, so the code sets its limits: one open request
for each conversation, 5 a day for a person and 10 for an address (D40). Asking again adds what was said
since. A Slack thread keeps only the hand-off's tool call, because its authors have different roles. CI's
eval caught that offering the tool made one answer skip the documents, and its description was changed.

## WB-139: Run it and plan going live

One conversation went from the web to WhatsApp on this machine, and `docs/channels.md` says what going
live needs. (PR #319)

- [x] `APP_URL` and a token of our own sign the test messages, and Inngest's dev server points at the app
- [x] A question on the web, a code, then on WhatsApp `link <code>`, a follow-up and a report of damaged goods, each turn on the real model
- [x] The chat page, opened again, shows the WhatsApp turns, labeled
- [x] `/admin/channels` shows which channels are on, who has linked, each message sent, and why it did not leave the machine
- [x] An admin can open a conversation from there and read it whole, with its tool calls and channel labels
- [x] `docs/channels.md` lists what going live needs for SMS, WhatsApp and Slack
- [x] It also says what is unproven and what isn't built

The run was 3 turns on Haiku, 10 model calls, $0.0026. Each reply is marked failed, "no Twilio account
is configured", as expected. An admin reads only the conversations that a phone or Slack took part in
(D41). `pnpm channels:send` was added to repeat the run by hand. A hand-off request stops growing at
60,000 characters. Nothing ran on a real Twilio account, a real Slack workspace or Inngest Cloud.

## WB-140: Classify every operation

`docs/execution.md` says what kind of work each operation is, and a document sent to the API is read in
the background. (PR #321)

- [x] `docs/execution.md` has every operation in a table: a request, a stream, a job or a workflow, where it runs, and why
- [x] `POST /api/documents` stores the document, hands it to the workflow, and answers 202 with an address to follow
- [x] That address reports the document's state until it is done
- [x] Investigating a request stays a request, and is named as the next to move

The API's contract changed: it used to answer 201 with the request. A document with a doubtful field now
waits for a person, for up to 3 days (D42). The 202 came in 12 to 94 ms on this machine. Sending the same
document twice still files it twice.

## WB-141: A fair queue with dead letters

One sender can't take every place in the queue, and work that gives up is kept at `/admin/jobs`. (PR #322)

- [x] Each Inngest function has a cap. Documents run 2 at a time per sender, and 5 in all
- [x] Replies run one at a time per phone number, and 5 in all
- [x] `failFast`: an error the provider marks as final ends the run at once. Anything else is retried 3 times
- [x] A run that gives up is kept in `dead_letters` with its event, its owner and the error
- [x] `/admin/jobs` lists them by source and owner, and an admin can send one back once
- [x] The documents API keeps text and page addresses in the inbox beside files, under the sender's id

The course's totals are 10 and 20. They were lowered to 5 in PR #324, because Inngest's free plan runs 5
steps at once (D43). A phone reply that fails in the middle of its tool calls starts over, and can save a
note twice.

## WB-142: Load-test the queue

`pnpm load` sends 500 documents, 300 of them from one noisy sender, and fails if anyone is stuck or
anything is lost. (PR #323)

- [x] A noisy sender's 300 documents go first, 100 of them broken PDFs, then 50 each from 4 others
- [x] It counts, per sender, what was sent, read and failed, the dead letters, and the time to done
- [x] The results are written down, with what they show and what they don't

On Haiku the others finished within 70 s of a 296 s backlog, with exactly 100 dead letters and nothing
lost, for $0.20. It is free with a stand-in for the model. The watch also tells the alert team when
documents have waited over 30 minutes (D44). It ran with 10 steps at once: with today's 5, small senders
wait longer. Not tested on Inngest Cloud.

## WB-143: Domain events on Postgres

Filing a request writes an event in the same statement, and 2 consumers read it: one tells the team, the
other counts it. (PR #324)

- [x] `createRequest` writes the request and its `request.created` event in one SQL statement
- [x] The consumers, notifications and analytics, each read after their own position, in order
- [x] The notification is made once per event id
- [x] Readers by topic and version. An event that fails 3 times is set aside, and the ones after it go on
- [x] An Inngest function delivers the events right after a request is filed, on demand and every 15 minutes, one run at a time
- [x] A consumer reads only events from transactions older than every one still running

The course delivers every minute; ours starts at once, and the schedule only catches what was missed
(D45). While PostHog is out, its events wait. The test with a transaction held open needs a real Postgres,
so CI skips it. Not tested on Neon or with the real PostHog.

## WB-144: Chat replies that survive a reload

A reload in the middle of a reply no longer loses it: the page comes back to it and follows it to its
end. (PR #325)

- [x] `startReply` in `src/lib/resumable.ts` keeps a copy of each reply in parts, about a tenth of a second each
- [x] `GET /api/chat/<id>/stream` replays the reply from its start and follows it, or answers 204
- [x] The page asks for the reply under way when it loads
- [x] The browser keeps the conversation as soon as a message is sent

The parts are in Postgres and not Redis (D46). A reply now goes on when its page closes, so Stop got a way
of its own to end the model's work. If the connection drops while the person watches, they still see an
error, and Retry makes a second reply.

## WB-145: WebSockets and serverless limits

The team follows a voice call live at `/admin/calls`, and an agent can write to the caller. (PR #326)

- [x] `pnpm realtime`, a WebSocket server: staff watch every call, and the agent role can write into one
- [x] Postgres carries every frame between instances, with `LISTEN` and `NOTIFY` on the tenant's channel
- [x] The voice line's turns are published, and it shows what the team writes
- [x] `/admin/calls` follows every call
- [x] `docs/execution.md` has the serverless limits, and says what runs where and why
- [x] It names investigations and large uploads as what doesn't fit a function
- [x] The schema is applied under a lock, so several processes can start at once on an empty database

The app publishes what was said; in the course the page does. Nothing is stored, and the caller is told
that the team can follow (D47). The server has no host yet, so the deployed site has no live calls, and it
is not proven on Neon. Without the lock, 2 of 3 processes failed at start.
