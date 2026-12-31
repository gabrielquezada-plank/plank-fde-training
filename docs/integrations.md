# Integrations

How WorkBot reaches each of the customer's systems, decided before any integration code is
written. The route decides what WorkBot owns itself: the auth, the tool definitions, or a
sync. The same hard parts come back with every customer: OAuth and token refresh per user,
API coverage that changes, and rate limits with retries.

Fieldstone Supply is a made-up customer, and its note
([`brain/customers/fieldstone-supply.md`](../brain/customers/fieldstone-supply.md)) names no
ticketing system, calendar or mail provider. The systems below are **assumptions** for it,
chosen so that one route can run today.

## The 3 routes

- **Composio:** a catalog of tools with managed auth. It keeps a connected account per user,
  fires triggers from the app into the agent, and the agent uses the catalog's tool
  definitions instead of ours.
- **Nango:** managed auth with syncs. We define what to pull; Nango keeps a cached copy fresh,
  streams the changes, and maps providers onto unified models.
- **The vendor's own MCP server:** the vendor maintains the tool surface and we connect to it,
  adding OAuth where a person's own authorization is needed.

**Build or buy:** hand-build the integrations at the core of the product, and use a platform
for the long tail. A platform gives auth and breadth, but takes over the tool definitions and
puts a dependency in the middle of every call.

## Each system, its route

| System                          | Assumed provider                       | Route                                                           | What the route needs                                                                                  | Result                |
| ------------------------------- | -------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | --------------------- |
| Ticketing                       | GitHub issues, in a sandbox repository | The vendor's MCP server (`https://api.githubcopilot.com/mcp/`)  | A fine-grained token for that one repository, Issues read and write; `GITHUB_TOKEN` and `GITHUB_REPO` | **measured** (Day 27) |
| Calendar (the Day 18 reminders) | Google Calendar                        | Nango, if built                                                 | A Nango account, a Google OAuth app, and each person's consent                                        | from documentation    |
| Mail (the documents' inbox)     | Gmail or Outlook                       | Composio, if built                                              | A Composio account and key, and a connected account per mailbox                                       | from documentation    |
| Analytics                       | PostHog                                | Hand-built, already: `mcp/posthog.ts`, for the coding CLIs only | `POSTHOG_PROJECT_ID` and `POSTHOG_PERSONAL_KEY`                                                       | built (Day 5)         |

**Ticketing** is the one route that can run today: GitHub's remote MCP server takes a bearer
token, so it needs no OAuth app and no platform account.

- An `X-MCP-Toolsets: issues` header narrows its tools to those about issues (46 to 10 in
  the course's run).
- `X-MCP-Readonly: true` hides the write tools: WorkBot's probe saw 6 (`get_label`,
  `issue_read`, `list_issue_fields`, `list_issue_types`, `list_issues`, `search_issues`).
- **Whose name a call carries:** the signed-in person's own token when they connected one on
  `/settings`, and the app's `GITHUB_TOKEN` otherwise (`githubToken` in `src/lib/github.ts`).
  An own token that fails says so, and the app's is never tried in its place. The sync runs for
  nobody, so it uses the app's. Connecting is by pasting a token: an OAuth sign-in, through the
  MCP SDK's `OAuthClientProvider`, isn't built.
- The tickets live in a **separate sandbox repository** the user creates, holding made-up
  issues only, not in this repository, which is public and is the course's record. The token
  lives in `.env.local`, is read through `src/lib/env.ts`, and is never printed.

**Measured** with `pnpm github:probe` (2026-12-22, read-only, one run): connecting 0.95 s,
the tool list 0.34 s, a page of the 5 sandbox issues 1.17 s. A fake token fails the
connection itself with `401 unauthorized: token authentication failed`, before any tool
runs.

**Calendar:** no calendar account exists, so the Day 18 reminders (`inngest/reminders.ts`)
stay on their own schedule, and this row is from documentation.

**Mail:** documents arrive by upload today (`/admin/inbox` and `/api/documents`). Reading a mailbox would put a
document in the inbox when it arrives, but no mailbox exists, so this row is from
documentation.

## The routes not taken, and why

- **Composio for ticketing:** ticketing is at the core of the product (requests become
  tickets), so its tool definitions should be ours: 3 tools that say what WorkBot means, not a
  catalog's. Its managed per-user auth would matter only once filings must carry each
  person's name.
- **Nango for ticketing:** its syncs are the one piece WorkBot needs, but for one system with a
  token, a 15-minute Inngest function and one table do the same, with no new service in the
  middle of every call.
- **Hand-built REST for ticketing:** GitHub maintains the MCP server's tool surface, so
  WorkBot writes a small client and no API wrapper. REST stays the fallback if the MCP server
  changes under us.
- **The vendor's MCP server for calendar and mail:** a person's calendar or mailbox needs
  that person's OAuth consent whatever the route, and per-user OAuth with token refresh is
  what a platform sells. These are the long tail, so a platform is the right buy when one is
  needed.

## What a platform adds beyond auth

Token refresh per user, a catalog of providers, triggers and webhooks from the app into the
agent, syncs that keep a cached copy fresh, unified models across providers, and retries
around rate limits.

**What WorkBot needs today is the sync**, for one system: a local copy of the tickets that
answers faster than the vendor and keeps answering when the token or the vendor fails.
**Decision: build it in-house** on what already runs (principle 7, boring technology,
[`brain/architecture/principles.md`](../brain/architecture/principles.md)): an Inngest
function and a Postgres table. The repository and the token are configuration, not code
(principle 6). The decision is D19 in
[`brain/architecture/decisions.md`](../brain/architecture/decisions.md).

## Writes, once per key

`file_ticket` and `comment_on_ticket` (`src/lib/github.ts`) write through `once` in
`src/lib/tickets.ts`. It claims the kind and key in `filings` with an insert only one caller
can win, then writes, then records the number and link. A repeated key gets the record; a
fresh claim with no record yet is reported in flight. When the record can't be trusted (the
write threw, or a claim has had no result for 5 minutes), `once` looks in GitHub for the
write's last line, `Filed by WorkBot (KEY).` or `Commented by WorkBot (KEY).`, from an hour
before the first claim, and writes only when nothing is there. A call is cut off after a
minute, so no write is still running when its claim goes stale.

**One gap remains,** in GitHub's own consistency: if `list_issues` doesn't show a filing yet,
seconds after it was made, a look that follows a lost response could miss it and file again.

## What was built

Ticketing, end to end, on the route chosen above:

- **The MCP client** (`src/lib/mcp.ts`, with `githubConnect` in `src/lib/github.ts`): connect,
  list the tools, call one, close. Each call is cut off after a minute.
- **The sync** (`sync` in `src/inngest/sync.ts`, `pullTickets` in `src/lib/tickets.ts`): every
  15 minutes, and on **Sync now** at `/admin/tickets`, it pulls what changed since the newest
  change in the copy, 100 issues a page, into `tickets`, and records the pull in `syncs`. Then
  it maps every WorkBot request into `tickets` and every document's sender into `contacts`.
- **Freshness, measured** (`src/lib/freshness.ts`, the cards on `/admin/tickets`): 3 paths keep
  the copy, and each logs how far behind it left it, in seconds, in `sync_log`.
  - **The pull** logs each change's age when it lands. The backfill (the first pull) logs
    nothing, since its lag is the age of old issues, and the newest row that `since` returns
    again isn't logged twice.
  - **The webhook** (`POST /api/webhooks/github`, `src/lib/github-webhook.ts`) checks
    `X-Hub-Signature-256` against `GITHUB_WEBHOOK_SECRET` in constant time, takes only `issues`
    events for `GITHUB_REPO`, and replaces the row through `fromIssue`, or drops it on
    `deleted`. Without the secret it answers 503 and takes nothing; a wrong signature gets 401,
    another event or repository 204, a body that isn't an issue 400. A redelivery is harmless
    because of the upsert's version check, so `X-GitHub-Delivery` isn't stored.
  - **The reconciliation** (`reconcile`, nightly at 03:00 UTC and on **Reconcile now**) pulls
    every issue, asking for `OPEN` and then `CLOSED` by name. It logs `missed` for each issue
    the copy held an older version of (or none), and `gone` for each row GitHub no longer
    lists, which it drops.
- **One shape per concept** (`src/lib/unified.ts`): a ticket or a contact looks the same
  whatever its source. `fromIssue` reads GitHub's list and webhook shapes alike, `fromLogin`
  the people on an issue, `fromRequest` a WorkBot request (its team already set), and
  `fromDocument` a document's sender (a job posting names nobody). The provider's record stays
  whole in `raw`, and a field only one provider has stays there until a second one needs it.
  Ids are `source#key`, such as `github#owner/repo#164`; a contact from a document is keyed by
  its email, lower-cased, so a sender seen twice is one row, and the upsert fills only what the
  row lacked. A ticket's version older than the row's is dropped.
- **Rules before the model** (`content/rules.rules` and the customer's, run by `applyRules` in `src/lib/rules.ts`):
  an ordered table of conditions (`matches` a pattern, `missing`, `over` a number) and actions
  (`set`, `normalizePhone`, `companyFromEmail`, `flag`), each rule seeing the record as the
  ones before it left it. Its 9 rules normalize a phone to E.164, derive a company from an
  email's domain, route a ticket without a team to finance, support or operations by a label
  naming the team and then by its **title's** words (not its body's), and flag a USD invoice over $5,000 for a person. Every
  change leaves `{rule, field, from, to}` in the row's `applied`, and a rule that changes
  nothing writes nothing. The file is checked at load: a duplicate id or a team that isn't in
  `content/customers/<id>.json` stops the app. The routing keywords restate the customer's filing
  rules in a second form; one configuration both read is Day 29's work.
- **A cache with a stated age** (`cached` in `src/lib/cache.ts`) for reads of sources WorkBot
  doesn't copy. `read_url` keeps a page for an hour and starts its answer `As of 14:02 UTC:`,
  so the model and the person reading know how old the page is. An entry is keyed by the
  current trace's tenant and the key, so one tenant never gets another's value; the terminal
  runs every turn as `terminal`. A read is a `hit`, `stale` (served at once, replaced behind
  the read through Next's `after()` in a route) or `miss`, and every read lands in
  `cache_reads` with the age it served; the fourth card on `/admin/tickets` shows the hit
  rate and the median age. Two stale reads at once may both refetch, which is accepted.
- **Freshness is set per source today, and belongs to the field.** A page lasts an hour; the
  ticket copy is up to 15 minutes behind by pull and seconds behind by webhook. A CRM would
  want ages per field (an email rarely changes, a deal's stage hourly): the same `cache`
  table keyed by field, which isn't built. Pick the age from what a wrong cached answer
  costs, measured by the card's hit rate and age. The copy is **invalidated by
  replacement**: a webhook or a pull replaces a ticket's row, so it follows the system's own
  events, and a ticket WorkBot files reaches the copy the same way rather than by a
  write-through.
- **4 tools** (`githubTools` in `src/lib/github.ts`), in the chat
  whenever `GITHUB_TOKEN` and `GITHUB_REPO` are set. A viewer gets the 2 that read, and an agent
  or admin all 4; the public chat gets none. Each checks the role when it runs (D26).

| Tool                | Inputs                             | Side effect                                                                                | What it refuses                                                                                                                                  |
| ------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `find_ticket`       | `words`                            | none: it reads the local copy, never GitHub                                                | nothing; says when no ticket holds every word                                                                                                    |
| `file_ticket`       | `title`, `body`, `key`, `dry_run`  | one new issue, readable by everyone with access, its body ending `Filed by WorkBot (KEY).` | a second issue under a key already used (returns the first); a write while the key's first is in flight; a malformed key; any write on `dry_run` |
| `comment_on_ticket` | `number`, `text`, `key`, `dry_run` | one comment, ending `Commented by WorkBot (KEY).`                                          | the same as `file_ticket`, per key, apart from filings                                                                                           |
| `find_contact`      | `words`                            | none: it reads `contacts`                                                                  | nothing; says when no contact holds every word; its description says the details are for replying, never for a ticket                            |

No tool closes, reassigns, labels or deletes a ticket. `find_ticket` prints a ticket's team when a rule set one; GitHub's other issue tools are never
shown to the model.

## The 3 routes compared

Every cell is labelled: **measured** (on WorkBot, at commit `521f5cf`, reproducible below),
**from documentation** (the page is cited), or **unknown** (nothing run, and the documentation
read doesn't say). Composio and Nango were not run: each needs an account, and none was opened.
Their pages were read once, on 2026-12-22.

| Dimension                        | GitHub's MCP server (built)                                                                                                                                                                                                                                                                                                                                                                                     | Composio                                                                                                                                                                                                                                                     | Nango                                                                                                                                                                                                                                       |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Time to a first working call     | **Measured:** a token and 2 variables, no account to open; then connecting 0.95 s, the tool list 0.34 s, a page of 5 issues 1.17 s. The time to make the token wasn't timed (**unknown**).                                                                                                                                                                                                                      | **From documentation:** install `@composio/core`, an API key from the dashboard, `composio.create(user_id)`, then `session.tools()`; GitHub needs a Connect Link first, waiting up to 60 s for it to turn active ([quickstart][c-quick]). Time: **unknown**. | **From documentation:** sign up, copy the environment's key, enable the API (`POST /integrations`), then a session per user returns an MCP URL and token for the agent ([quickstart][n-quick]); "in minutes", no figure. Time: **unknown**. |
| Auth per user                    | **Measured:** none in that run, where everything acted as the app's token. Built since: a person can connect a token of their own. **From documentation:** the server also takes OAuth ([README][gh-mcp]), not built here.                                                                                                                                                                                      | **From documentation:** a connected account per `user_id`; Composio "stores credentials, refreshes OAuth tokens where the provider supports refresh" ([managed auth][c-auth]).                                                                               | **From documentation:** "one connection = one end-user account", with "pre-built authentication, secure credentials storage, and token refreshing" ([pricing][n-price]).                                                                    |
| Schema control                   | **Measured:** full. The model sees our 3 tools (`find_ticket`, `file_ticket`, `comment_on_ticket`), written by us over the server's issue tools (6 of them read-only, plus its writes); the copy's shape is our `tickets` table.                                                                                                                                                                                | **From documentation:** your own tools stay "in your application" while Composio handles their auth ([managed auth][c-auth]); custom connectors are Enterprise ([pricing][c-price]). Editing the catalog's tool schemas: **unknown**.                        | **From documentation:** "add your own tools in TypeScript and add customer-specific config" ([docs][n-docs]). Defining your own record models: **unknown**.                                                                                 |
| What breaks when a token expires | **Measured** (with a fake token): the connection fails with `401 unauthorized: token authentication failed` before any tool runs. By the code and its tests: `find_ticket` keeps answering from the copy, the sync and both writes fail until a new token is set. A fine-grained token expires after 30 days by default, 1 to 366 days or none if allowed ([tokens][gh-pat]); this token's expiry: **unknown**. | **From documentation:** the connection turns `EXPIRED` or `REVOKED`; "stop using it and ask its owner to reconnect" ([managed auth][c-auth]). What a running agent sees: **unknown**.                                                                        | **From documentation:** token refreshing is built in ([pricing][n-price]). What happens when a refresh fails: **unknown** (not on the pages read).                                                                                          |
| Coverage                         | **Measured:** issues in one repository: list, read, create, comment, update (the `issues` toolset; 6 tools read-only). **From documentation:** other toolsets cover repositories, pull requests, Actions and code security ([README][gh-mcp]).                                                                                                                                                                  | **From documentation:** GitHub is supported; "2,000+ apps" ([pricing][c-price]), "1,500+ apps" in the quickstart ([quickstart][c-quick]).                                                                                                                    | **From documentation:** GitHub is supported ([quickstart][n-quick]); "1,800+ APIs" ([docs][n-docs]).                                                                                                                                        |
| Cost                             | **Measured:** no GitHub charge for the probe, the 2 syncs and the live test; our code is 147 lines of client, 283 of sync and 323 of tools (below). **From documentation:** the server is MIT-licensed; any price: **unknown** ([README][gh-mcp]).                                                                                                                                                              | **From documentation:** free for 10,000 tool calls a month and 3 members; Standard $18 a seat a month, then $0.001 a call, "coming soon" ([pricing][c-price]).                                                                                               | **From documentation:** free up to 10 connections and 10,000 tool calls; then $50 a month in credits, $0.29 a connection a month and $0.001 a tool call ([pricing][n-price]). Self-hosting is an option ([docs][n-docs]).                   |

[gh-pat]: https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens
[gh-mcp]: https://github.com/github/github-mcp-server
[c-auth]: https://docs.composio.dev/docs/authentication/managed-auth-for-custom-tools
[c-quick]: https://docs.composio.dev/docs/quickstart
[c-price]: https://composio.dev/pricing
[n-docs]: https://nango.dev/docs/
[n-quick]: https://nango.dev/docs/getting-started/quickstart.md
[n-price]: https://nango.dev/pricing

**The lines of code** (`wc -l`, at `521f5cf`; the course's run had 57, 70 and 140):

| Part       | Files                                                                                                                                        | Lines |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| The client | `src/lib/mcp.ts` (103), `src/lib/github.ts` lines 1-44 (44)                                                                                  | 147   |
| The sync   | `src/lib/tickets.ts` lines 1-227 (227), `src/inngest/sync-tickets.ts` (31), the `tickets` and `syncs` statements in `src/lib/schema.ts` (25) | 283   |
| The tools  | `src/lib/github.ts` lines 45-240 (196), `once` in `src/lib/tickets.ts` lines 228-339 (112), the `filings` statements (15)                    | 323   |

Ours run longer than the course's because every reply is parsed with Zod, the sync is scoped
per repository, and `once` covers a crash, a lost response and a timeout, each with a test.

### Reproduce the measured column

You need a GitHub account and a repository of your own with a few issues, and a
fine-grained token for that one repository with **Issues: read and write**. Put
`GITHUB_TOKEN` and `GITHUB_REPO` (`owner/name`) in `.env.local`. None of these calls a model.

1. **The timings and the 401:** `pnpm github:probe` prints the time to connect, to list the
   tools and to read a page, then the error a fake token gets.
2. **The sync:** `pnpm dev` and `pnpm inngest`, then **Sync now** at `/admin/tickets`: the
   first pull copies every issue; a second sends `since` and copies only what changed.
3. **The tools, against the real server:**
   `LIVE_PROVIDER=anthropic pnpm exec vitest run --config vitest.live.config.mts src/lib/github.live.test.ts`
   files one issue, repeats it under the same key (and gets the first back), comments, and
   closes the issue. It writes to your repository.
4. **The lines:** check out `521f5cf`, then `wc -l src/lib/mcp.ts src/inngest/sync-tickets.ts`,
   and `sed -n '1,44p' src/lib/github.ts | wc -l` with the other ranges in the table above.

## The choice

The numbers agree with the rule; nothing in them argues for another route here.

- **The vendor's own MCP server where one exists**, as for ticketing: no account and no
  middleman, our own 3 tools on top, a first call within a second and a half of connecting.
- **A platform for the long tail** (calendar, mail, a CRM): per-user OAuth with refresh is
  what each sells, and each user's consent is needed whatever the route.
- **A platform again when the data must be synced and the team would rather not own the
  sync.** For one system we own it, at 283 lines and an Inngest function; a second synced
  system, or one needing each user's own access, is where Nango's syncs would pay.

## Out of scope, and why

- **A CRM through Composio:** the made-up customer names no CRM, and connecting one needs a
  Composio account and a connected account per user; none was opened.
- **The calendar reminders:** there is no calendar account, so the Day 18 reminders
  (`inngest/reminders.ts`) stay on their own schedule.
- **An OAuth sign-in to GitHub:** a person pastes a token instead. OAuth needs an app
  registered at GitHub and the SDK's `OAuthClientProvider`.

## The flow, drawn before it's written

```mermaid
flowchart LR
  subgraph GitHub["GitHub (sandbox repository)"]
    MCP["GitHub's MCP server<br>toolset: issues"]
  end
  subgraph Inngest
    Sync["sync<br>every 15 minutes,<br>since the newest change;<br>reconcile nightly, in full"]
  end
  subgraph App["WorkBot (src/lib)"]
    Client["MCP client<br>connect, list tools, call"]
    Find["find_ticket"]
    File["file_ticket<br>dry run, idempotency key"]
    Comment["comment_on_ticket<br>dry run, idempotency key"]
    Agent["the assistant"]
  end
  Tickets[("tickets<br>the local copy")]
  Filings[("filings<br>one write per key")]
  Sync -- "list_issues, 100 a page (read-only)" --> Client
  Client --> MCP
  Sync -- upsert --> Tickets
  Agent --> Find
  Find -- reads --> Tickets
  Agent --> File
  Agent --> Comment
  File -- "claim the key" --> Filings
  Comment -- "claim the key" --> Filings
  File == "WRITE: issue_write" ==> Client
  Comment == "WRITE: add_issue_comment" ==> Client
```

The thick arrows are the only writes to the customer's system. Every read the assistant makes
goes to the local copy, so a failing token or vendor slows nothing but the next sync.
