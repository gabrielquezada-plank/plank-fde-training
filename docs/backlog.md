# Backlog

A copy of WorkBot's Linear tickets, team `WB`, so a Claude Code session can read a
ticket by its path. Linear is the source of truth; update this file when a ticket
changes there.

Sizes: **S** is under an hour, **M** is 2 to 4 hours. Put the ticket id in a commit
subject, such as `Add the intake form (WB-6)`, to link the commit to its criteria.
Ticket ids go in commit subjects only, never in code.

| ID    | Title                                         | Size | Status  |
| ----- | --------------------------------------------- | ---- | ------- |
| WB-1  | Landing page                                  | M    | Done    |
| WB-2  | Settings page with the environment and commit | S    | Done    |
| WB-3  | Health check endpoint                         | S    | Done    |
| WB-4  | 404 page, metadata, icon and robots.txt       | S    | Done    |
| WB-5  | Request data model                            | M    | Done    |
| WB-6  | Intake form                                   | M    | Done    |
| WB-7  | Request list                                  | M    | Done    |
| WB-8  | Requests API                                  | M    | Done    |
| WB-9  | Admin layout                                  | S    | Done    |
| WB-10 | Admin overview                                | S    | Done    |
| WB-11 | Move settings into admin                      | S    | Done    |
| WB-12 | Request detail page                           | S    | Todo    |
| WB-13 | Change a request's status                     | S    | Todo    |
| WB-14 | Filter the request list                       | M    | Todo    |
| WB-15 | Company policies                              | M    | Todo    |
| WB-16 | Move requests into Postgres                   | M    | Backlog |
| WB-17 | Use a hosted Postgres in production           | M    | Backlog |
| WB-18 | Build a database MCP server                   | M    | Backlog |
| WB-19 | Track the intake funnel                       | M    | Backlog |
| WB-20 | Build a PostHog MCP server                    | M    | Backlog |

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

Claude Code can check which funnel events fired and fix the gaps.

- [ ] src/mcp/posthog.ts exports posthogServer(api) with get-events (by name, visitor and time window), get-event-definitions, and check-event-fired (a one-sentence answer for the last N minutes), and strips PostHog's own $ properties
- [ ] A test with a fake fetch asserts the URLs the server builds and the shape it returns
- [ ] mcp/posthog.ts at the repository root reads POSTHOG_PROJECT_ID and POSTHOG_PERSONAL_KEY from .env.local, serves on stdio, and has a .mcp.json entry shaped like the database one
- [ ] After running the funnel, Claude Code reports which events fired in the last 10 minutes, which step has no event and which event lacks a property, and after its fixes every step has its event
