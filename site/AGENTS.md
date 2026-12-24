# AGENTS.md

This folder is WorkBot's public site, `workbot-site`: a separate Next.js app in the
same pnpm workspace as the WorkBot app at the repository root. It runs on port 3001.

## What it is

- A marketing page that tells visitors what WorkBot does: the product in one
  sentence and its capabilities.
- Static content. Every page can be prerendered at build time.

## What it is not

- Not the app. It has no requests, policies, admin pages or sign-in, and it does
  not import anything from the root `src/`. Day 29 adds shared packages.
- No database, no API routes, and no environment variables or secrets.

## Commands

Run them from the repository root, or drop `--filter workbot-site` inside `site/`.

| Command                            | What it does                            |
| ---------------------------------- | --------------------------------------- |
| `pnpm --filter workbot-site dev`   | Serve the site at http://localhost:3001 |
| `pnpm --filter workbot-site check` | Lint, typecheck and build the site      |

The root `pnpm check` runs the site's lint, typecheck and build. This app has its own
`next.config.ts`, `tsconfig.json` and ESLint config; the root ones exclude `site/`.
Prettier runs from the root for both apps.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
