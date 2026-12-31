# AGENTS.md

WorkBot is an enterprise workflow platform built during Plank's AI FDE course. It is
a Next.js app (App Router, TypeScript, Tailwind CSS 4, shadcn/ui) managed with pnpm.
Commits are read to verify each course day, so keep them small and their messages honest.

## Commands

| Command               | What it does                                                     |
| --------------------- | ---------------------------------------------------------------- |
| `pnpm dev`            | Start the dev server at http://localhost:3000                    |
| `pnpm lint`           | Run ESLint; any warning fails                                    |
| `pnpm format`         | Format every file with Prettier                                  |
| `pnpm typecheck`      | Generate Next.js route types, then run `tsc --noEmit`            |
| `pnpm build`          | Production build                                                 |
| `pnpm test`           | Unit tests, offline                                              |
| `pnpm test:live`      | A few live tests through the Claude Code CLI (subscription)      |
| `pnpm test:live:api`  | The same tests on the Anthropic API key (costs money)            |
| `pnpm inngest`        | Inngest's dev server at localhost:8288, for the workflows        |
| `pnpm eval`           | Chat, document, triage and injection evals; `--gate` (paid)      |
| `pnpm eval:calibrate` | Compare the judge with a person's scores (API key, paid)         |
| `pnpm eval:generate`  | Candidate eval cases to review (API key, costs money)            |
| `pnpm routes`         | Chat, extraction and triage evals per model size (API key)       |
| `pnpm frameworks`     | Research agent on LangGraph, Claude or OpenAI SDK (paid)         |
| `pnpm formats`        | What each way of reading a file gets right and costs (paid)      |
| `pnpm generate`       | Write the files of each entity in `content/entities/`; `--check` |
| `pnpm channels:send`  | A signed SMS or WhatsApp message to this machine (paid)          |
| `pnpm load`           | Load-test the document queue; free, or on Haiku with `--paid`    |
| `pnpm realtime`       | The WebSocket server of live calls, beside `pnpm dev`            |
| `pnpm users`          | Add people and services, issue and revoke their keys             |
| `pnpm check`          | Every check, in parallel and cached; `--force` reruns all        |

**Public site:** `site/` is a second Next.js app, `workbot-site`, in the same pnpm
workspace (one lockfile). It has its own configs and `site/AGENTS.md`, and the root
`pnpm check` runs its lint, typecheck and build too.

Run `pnpm test:live` after you change the system prompt or a provider. It uses the
`claude-cli` provider, which runs `claude -p` on your Claude Code subscription, for
local testing only. `pnpm test:live:api` runs the same tests on the API key in
`.env.local` and spends money, so run it only to check the API itself.

**Browser:** `src/lib/browser-agent.ts` drives a headless browser through Playwright: the
machine's Google Chrome, or else Playwright's Chromium (`pnpm exec playwright-core install
chromium`). Its live test skips when neither is installed, as in CI.

**Video:** `src/lib/video.ts` and `pnpm video` run `ffmpeg` and `ffprobe` (`brew install
ffmpeg`). Their tests skip locally without them; CI installs ffmpeg, so they run there.

Run `pnpm check` before you call a change done. CI runs it on pushes to `main` and on
pull requests, and a change that fails it is not finished. It runs `generate --check`, lint,
the Prettier check, typecheck, tests and build through Turborepo (`turbo.json`), which
restores a task whose inputs didn't change instead of running it. Run `pnpm check --force`
to rerun everything, such as after installing ffmpeg or Chrome or changing Node. A test or
build that reads a new environment variable needs it listed in `turbo.json`.

**Claude Code setup:** skills `/pr-loop`, `/feature-dev`, `/component`, `/api-route`,
`/pre-deploy`, `/pr-review`, `/explainlikeiam5` and `/walkthrough` live in `.claude/skills/`
(`/walkthrough [area]` explains the system design, the folders, the trade-offs and the
differences from the course to an engineer, in a Claude Doc; `/explainlikeiam5 <anything>` explains a ticket, feature or file plainly, from Linear,
the backlog, the git history and the code, including how to test it; `/pr-loop` and
`/feature-dev` run `/explainlikeiam5 entry WB-N` to keep `docs/explain-like-five.md`); the reviewers `bug-hunter`, `performance-reviewer`,
`security-reviewer` and `brief-reviewer` live in `.claude/agents/`; and a PostToolUse hook in
`.claude/settings.json` runs Prettier on every file Claude edits or writes. `.mcp.json`
connects the Linear, GitHub and Figma MCP servers; sign-in tokens stay outside the repo.
It also starts two local servers over stdio: `mcp/database.ts`, a read-only database
server that needs a `postgres://` `DATABASE_URL` in `.env.local`, and `mcp/posthog.ts`,
which reads analytics events and needs `POSTHOG_PROJECT_ID` and `POSTHOG_PERSONAL_KEY`.

**Folder instructions:** `src/app/api/AGENTS.md` holds the rules for API routes,
`content/knowledge/AGENTS.md` the rules for knowledge base documents, and `site/AGENTS.md`
the public site's. Each has a one-line `CLAUDE.md` (`@AGENTS.md`) beside it, so Claude Code
loads it the first time a session reads or edits a file in that folder.

**One policy for 3 CLIs:** this file, `.claude/settings.json`, `.mcp.json` and
`.claude/skills/` are the source. Claude Code, Codex and OpenCode each read it from their
own files:

|              | Claude Code                                     | Codex                                                   | OpenCode                                                  |
| ------------ | ----------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------------- |
| Instructions | `CLAUDE.md` (`@AGENTS.md`), and the nested ones | `AGENTS.md`, and the nested ones                        | `AGENTS.md`, and the nested ones listed in `instructions` |
| Permissions  | `.claude/settings.json`                         | `.codex/config.toml`, profile `workbot`                 | `opencode.jsonc`, `permission`                            |
| MCP servers  | `.mcp.json`                                     | `.codex/config.toml`, `[mcp_servers.*]`                 | `opencode.jsonc`, `mcp`                                   |
| Skills       | `.claude/skills/`                               | `.agents/skills` (a link to it) and `[[skills.config]]` | `.claude/skills/`, and commands in `.opencode/commands/`  |

When you add or change a skill, run `pnpm sync:commands` to rewrite OpenCode's commands,
and add a Codex entry for a new skill. Codex reads `.codex/config.toml` only after you
trust the project in an interactive `codex` session. No config holds a secret: the local
servers read `.env.local` themselves, and every CLI is denied reading it.
`scripts/agent-config.test.ts` fails when the 3 drift apart. `docs/agentic-development.md`
is the workflow: a brief per task (the Task issue form), the PR template, and which CLI
suits which task.

**Company brain:** `brain/` holds what stays true about WorkBot: the product, the
decisions (D1, D2 and on), the customer and our style. Read `brain/README.md`, the index,
first; open a note by its path only when the task needs it, and cite the note you relied
on. The brain is ours; the knowledge base in `content/knowledge/` is the customer's, and
WorkBot's assistant reads only that.

**The customer:** what varies by customer (its name, the assistant's name, the teams, the
filing rules, the alert team, the departments, the sections customers may read, and its
`settings` overrides) lives in `content/customers/<id>.json`; `CUSTOMER` (in `env.ts`) names
the file a deployment serves, `fieldstone-supply` by default, and `src/lib/customer.ts` parses
it at start. Read it from there; never hard-code a team or the company in code. It is server
code: a Client Component gets the assistant's name or the teams as props, and the request
schemas that check a team come from `src/lib/requests.ts`. A tenant is a build: build and
start with the same `CUSTOMER`. Postgres keeps each tenant's rows apart (`src/lib/schema.ts`):
query only through `src/lib/db.ts`, and start a new table's natural key with `tenant`. The product's defaults are `content/defaults.json`, resolved
with the customer's overrides and the environment in one place, `src/lib/settings.ts`. The
product's rules (`content/rules.rules`) name no team; a customer's go beside its file, as
`<id>.rules`. Rules are written in a small language. `docs/config.md` has the steps to bring up a tenant,
add a rule or add an entity.

**Sign-in:** a caller is a user with a role: viewer, agent or admin. `src/lib/auth.ts` is the
only place that decides. Start every page's data and every Server Action with
`await requireUser(role)`, before any validation and outside any `try`, and every route with
`authorized(request, role)`. `src/lib/auth.test.ts` fails on one without a check. Offer a control
only to a role that can use it, with `Allowed` or `permits`. Every `tool()` names its `access`, the
lowest role that may call it, and checks it when it runs against the role in `withTrace`
(`src/lib/caller.ts`); a command that runs tools starts with `asOperator`, and a test uses
`actingAs`. Never lower a tool's access to make a test pass. A
person's own token is stored only through `src/lib/credentials.ts`, and an error that may quote
what was sent is logged with `logError` (`src/lib/redact.ts`). `docs/config.md` has the roles.

**Models:** every model call names a task (`chat`, `generate`, `research`, `summarize`,
`extract`, `triage`, `read`, `judge`, `analyze`) through `modelFor` in `src/lib/routing.ts`; the routes
come from `content/defaults.json`, a customer's `settings` and `ROUTES`, resolved in
`src/lib/settings.ts`. Never put a model id in application code.
`docs/routing.md` explains the table.

**Integrations:** a customer system is reached through `src/lib/mcp.ts` (GitHub's MCP server
for tickets, with `GITHUB_TOKEN` and `GITHUB_REPO`). The model sees tools in WorkBot's words,
never the vendor's; every write tool takes a key and a dry run and goes through `once` in
`src/lib/tickets.ts`. `docs/integrations.md` compares the routes; D20 in the brain is the rule.
Records from a source map into one shape in `src/lib/unified.ts`, rules go in
`content/rules.rules` (or the customer's `.rules`), and a read of a source that isn't copied goes through `cached` and
states its age; `docs/data-layer.md` holds the measurements, and D21 is the rule.

**Channels:** `docs/channels.md` says how SMS, WhatsApp and Slack behave, how to try them without an
account, what going live needs and what is still unproven. Update it when one of those changes.

**Execution:** `docs/execution.md` says which operations are requests, streams, jobs or workflows. Give a
new route, Server Action or Inngest function its row there; `scripts/execution-note.test.ts` fails without one.

**Security note:** `docs/security.md` answers a customer's security reviewer. Update it in the same
change as a role, a tool's access, a table, a provider or a retention window.
`scripts/security-note.test.ts` fails on a missing file, quoted test or table, not on a claim that
stopped being true.

**Architecture:** `docs/architecture.md` describes WorkBot as built: what runs, where the
state is, which model does what, and why. `docs/design/` holds designs for other briefs
built from the same parts, starting with `docs/design/brief-a.md`.

**Backlog:** `docs/backlog.md` copies the Linear tickets (WB-1 to WB-145), one section of
acceptance criteria each. When a change implements a ticket, end the commit subject with
its id, such as `(WB-6)`. Ticket ids go in commit subjects only, never in code.

## Conventions

Every change must follow these.

**Where files go**

- `src/app/` holds routes only: `page.tsx`, `layout.tsx`, `route.ts` and their
  special files. Components used by one route go in a `_components/` folder beside it.
- `src/components/ui/` is generated by shadcn. Add components with
  `pnpm dlx shadcn@latest add <name>`, not by hand.
- `src/components/` holds components shared across routes.
- `src/lib/` holds shared logic, data access and utilities. `src/hooks/` holds hooks.
- `src/inngest/` holds the workflow engine's client, events and functions, served at
  `/api/inngest`.
- Import through the `@/` alias (`@/components/...`), not long relative paths.
- Files that start with `// Generated from content/entities/` come from a description in
  `content/entities/`. Never edit one: change the description and run `pnpm generate`.
  `pnpm check` fails on a hand edit. `docs/config.md` describes the descriptions.

**Server Components by default**

A Server Component renders on the server and sends no JavaScript to the browser.
Every component is one unless its file starts with `"use client"`. Add `"use client"`
only when a component needs state, effects, event handlers or browser APIs, and put
it on the smallest component that needs them, so the pages around it stay on the
server. Fetch data in Server Components and pass it down as props.

**One module reads `process.env`**

`src/lib/env.ts` is the only file that reads `process.env`. It checks each variable
at startup and exports typed values. Everything else imports from `@/lib/env`.
Client Components never import it; a Server Component passes them the values they
need as props. Add a new variable to `env.ts` and to `.env.example` in the same
change.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
