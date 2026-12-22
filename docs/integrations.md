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
- **Limitation:** every read and filing acts as the token's account, not as the person asking.
  Acting with a person's own access means passing the MCP SDK's `OAuthClientProvider` in the
  transport's options instead of the token, with an OAuth app. That isn't built.
- The tickets live in a **separate sandbox repository** the user creates, holding made-up
  issues only, not in this repository, which is public and is the course's record. The token
  lives in `.env.local`, is read through `src/lib/env.ts`, and is never printed.

**Measured** with `pnpm github:probe` (2026-12-22, read-only, one run): connecting 0.95 s,
the tool list 0.34 s, a page of the 5 sandbox issues 1.17 s. A fake token fails the
connection itself with `401 unauthorized: token authentication failed`, before any tool
runs.

**Calendar:** no calendar account exists, so the Day 18 reminders (`inngest/reminders.ts`)
stay on their own schedule, and this row is from documentation.

**Mail:** documents arrive by upload today (`/api/documents`). Reading a mailbox would put a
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

## The flow, drawn before it's written

```mermaid
flowchart LR
  subgraph GitHub["GitHub (sandbox repository)"]
    MCP["GitHub's MCP server<br>toolset: issues"]
  end
  subgraph Inngest
    Sync["sync-tickets<br>every 15 minutes,<br>since the newest change"]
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
