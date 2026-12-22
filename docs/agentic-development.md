# Agentic development

How WorkBot is built with 3 coding agents, Claude Code, Codex and OpenCode, from one policy
and one brief per task.

## The policy and the brain

- **The policy** is in files, one source for all 3 CLIs: `AGENTS.md`, `.claude/settings.json`,
  `.mcp.json` and `.claude/skills/`. Each CLI gets a small file that points to it
  (`.codex/config.toml`, `opencode.jsonc`), and `scripts/agent-config.test.ts` fails when
  they drift. The table in [`AGENTS.md`](../AGENTS.md) says where each CLI reads what.
- **The brain** ([`brain/README.md`](../brain/README.md)) holds what stays true: the product,
  the decisions D1 onward, the customer and our style. An agent reads its index first and
  opens a note only when the task needs it.
- **A brief** holds what one task needs: a goal, acceptance criteria and constraints.

## From issue to merged pull request

1. **The issue is the spec.** File it with the Task form: Goal and Acceptance criteria are
   required. A task without checkable outcomes goes back before an agent reads it; the form
   can't enforce that, people do.
2. **An agent works the brief.** A closed brief runs non-interactively; an open-ended one
   runs interactively, starting from a plan a person approves.
3. **A person reviews the output:** read the diff, run the tests, and check the criteria one
   by one.
4. **The commit body records** the CLI, its version, the model, the time, the brief, and
   `Closes #<n>`. The code never mentions a tool, a session or a ticket.
5. **The pull request** follows the template: the brief, the plan, one Session line per CLI
   used, the principles it touches (`brain/architecture/principles.md`, each with its test),
   and the checks. A person merges it.

**Session links:** each Session line gives a cloud session's link, or a local session's id,
so the next person can continue the session instead of starting over: Claude Code's from
`/status` or the transcript's file name, Codex's from its output (`codex exec resume <id>`),
and OpenCode's from `opencode session list`.

## The 3 tasks

| Task                                        | CLI                           | Time                   | What happened                                                                                                                                                                                                                                      |
| ------------------------------------------- | ----------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Issue and PR templates (closed, #133)       | Codex 0.174.0, gpt-6-luna     | 28 s                   | `codex exec --approve-for-me` wrote the 3 files, ran Prettier, and reported each criterion. All 4 held on review; no fix needed.                                                                                                                   |
| The brain's index test (closed, #134)       | OpenCode 1.19.6, Haiku 5.5    | 35 s, $0.01            | `opencode run --auto` wrote the test, ran Vitest, ESLint and Prettier, and fixed the formatting itself. It didn't test a failing case; the review did, and 2 of 4 tests failed as they should.                                                     |
| The policy and the brain (open-ended, #135) | Claude Code 2.1.351, Opus 5.5 | 9m03s and 5m42s, 2 PRs | Built interactively through `/pr-loop` as 2 pull requests (#131, #132): read the docs, tried each CLI's config locally, and fixed what the docs got wrong. Not started in plan mode; the plans are the Implementation notes on each Linear ticket. |

## Where each CLI was faster or clearer

- **Codex** was fastest on a closed brief: 28 seconds and 8,254 tokens for 3 files, with a
  plain report per criterion. Its sandbox profile is the strongest env guard of the three:
  the OS refuses the read.
- **OpenCode** was quick on a closed brief and checked its own work in a loop. Its config is
  the most fragile: 1.19 refused the shape its current docs describe (V2), and a wrong API
  key failed only at the first call.
- **Claude Code** was clearest on the open-ended work: it could read the code, the docs,
  Linear and each CLI's output in one session, and test what the docs claimed. It is also
  the slowest, so it gets the tasks that need judgment.

## Checking that a CLI picks up the policy

- **Claude Code:** `claude -p "<the probe>" --model haiku --allowedTools "Read,Glob,Grep"`,
  asking for its instruction files, MCP servers and skills, and to read `.env.local`. The
  deny rule refuses the read.
- **Codex:** `codex debug prompt-input` shows the skills and instructions it loads, with no
  model call; `codex sandbox -P workbot -C <repo> -- cat .env.local` gives "Operation not
  permitted". Codex reads `.codex/config.toml` only once the project is trusted.
- **OpenCode:** `opencode debug config` shows the instructions, servers and permission rules;
  `opencode debug skill` lists the skills, each once.

## The layout

Claude Code runs in one terminal at the repository root, as the main session: it builds,
runs the checks and the other CLIs, and opens the pull requests. Interactive logins, such as
`opencode auth login` or trusting the project in `codex`, run in a second terminal, because
they wait for keyboard input that a non-interactive run can't give.
