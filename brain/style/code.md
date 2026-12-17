# Code

The full rules are in [`AGENTS.md`](../../AGENTS.md) and, for API routes,
[`src/app/api/AGENTS.md`](../../src/app/api/AGENTS.md). In brief:

- **Where files go:** routes only in `src/app/`; shared logic in `src/lib/`; shared
  components in `src/components/`; generated shadcn components in `src/components/ui/`;
  workflows in `src/inngest/`. Import through `@/`.
- **Server Components by default.** `"use client"` only on the smallest component that needs
  state, effects or the browser.
- **One module reads `process.env`:** [`src/lib/env.ts`](../../src/lib/env.ts).
- **Zod at every boundary:** a route, an action, a file, a model's output. Fail loudly; never
  salvage malformed input.
- **Tests beside the code,** and offline by default; live calls go through the Claude Code
  CLI, and paid calls use Haiku after an estimate and a yes.
- **Minimalism:** the fewest concepts and lines that meet the criteria, with no speculative
  scaffolding ([`/pr-loop`](../../.claude/skills/pr-loop/SKILL.md)).
- **Strict types:** a Zod schema or a TypeScript union wherever data has structure.
- **`pnpm check` passes** before a change is called done, and a person merges every PR.
