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
