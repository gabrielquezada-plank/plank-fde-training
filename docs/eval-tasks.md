# Eval tasks

Two tasks for the Day 25 fleet, in the same shape as `docs/fleet-tasks.md`: each fits one agent's session, changes files no other task changes, and names the test to write first. File them with `node scripts/fleet.mjs file docs/eval-tasks.md`, and work them into `day-25` with `node scripts/fleet.mjs run --base day-25 --local 2 --cloud 0 --batch 2`.

An agent's worktree holds no API key, so neither task can run an eval. When a criterion needs a measurement, the maintainer runs it on the pull request: CI's eval comment once F-51 is merged, or `pnpm eval` locally.

## F-51 CI: run the eval gate on pull requests and the full suite nightly

**Goal**

`pnpm eval --gate` exists (`cli/eval.ts`), but nothing runs it on a pull request. Add a GitHub Actions workflow that runs the smoke subset with the gate on every pull request that touches a prompt, a tool, a model, a knowledge document or an eval, posts the report as one comment that each run updates, and fails the check on FAIL. Every night it runs the full suite on `main`, records it, and commits the scoreboard line to `main`.

**Acceptance criteria**

- [ ] `.github/workflows/eval.yml` named `Eval` has 3 triggers: `pull_request` with a `paths` filter, `schedule` with `cron: "0 3 * * *"` (UTC), and `workflow_dispatch`
- [ ] The `paths` filter lists `src/lib/system-prompt.ts`, `src/lib/prompts.ts`, `src/lib/tools.ts`, `src/lib/tools/**`, `src/lib/knowledge*.ts`, `src/lib/routing.ts`, `src/lib/providers.ts`, `src/lib/eval*.ts`, `src/lib/scoreboard.ts`, `src/lib/extract*.ts`, `src/lib/intake.ts`, `cli/eval.ts`, `content/knowledge/**` and `content/eval/**`, but not `content/eval/scoreboard.jsonl` (a `!` line after `content/eval/**`)
- [ ] A `smoke` job runs only on `pull_request`, and only when `github.event.pull_request.head.repo.full_name == github.repository`, so a fork's pull request never gets the secret. Its permissions are `contents: read` and `pull-requests: write`
- [ ] The `smoke` job installs dependencies like `check.yml`, installs Chromium with `pnpm exec playwright-core install --with-deps chromium` (the extraction eval renders documents), then runs `pnpm eval --task all --smoke --gate --report eval-report.md` with `ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}` and `DATABASE_URL: memory://`, keeping its exit code
- [ ] Even when the gate fails, the job posts `eval-report.md`: it finds its own earlier comment on the pull request by the report's first line, `<!-- workbot-eval -->`, and edits it, or creates one when there is none (`gh api`, with `GH_TOKEN: ${{ github.token }}`). Then it exits with the eval's code, so FAIL turns the check red
- [ ] A `nightly` job runs only on `schedule` and `workflow_dispatch`, on `main`, with `contents: write` (its own permissions; the workflow's default stays `contents: read`). It runs `pnpm eval --task all --record` with the same secret and `DATABASE_URL`, then commits `content/eval/scoreboard.jsonl` as `github-actions[bot]` (`41898283+github-actions[bot]@users.noreply.github.com`) with the subject "Record the nightly eval run" and pushes to `main`. When the file didn't change, it commits nothing
- [ ] `concurrency` keeps one eval run per ref, cancelling the older run on a pull request, and never cancelling the nightly

**Constraints**

- Changes only `.github/workflows/eval.yml` and `scripts/eval-workflow.test.ts`.
- No new dependency. `ANTHROPIC_API_KEY` is the only secret it uses, and it never prints it. Don't change `check.yml`, `cli/eval.ts` or the scoreboard.
- The repository is public. GitHub gives no secrets to a fork's pull request, and the `head.repo` condition skips the job there too. One maintainer accepts that anyone who can push a branch here can spend the key; a GitHub environment with required reviewers is the fix when a second maintainer arrives. Say so in the pull request.

**Related code and docs**

- `cli/eval.ts`: `--smoke`, `--gate`, `--record` and `--report`, and its exit code
- `src/lib/scoreboard.ts`: `REPORT_MARK`, the report's first line
- `.github/workflows/check.yml`: how this repository installs pnpm, Node 26 and the dependencies
- `docs/routing.md`: the gate, the scoreboard and the noise

**Test**

Write `scripts/eval-workflow.test.ts` first. It reads `.github/workflows/eval.yml` as text and checks: the 3 triggers and the cron; that the `paths` filter includes `src/lib/system-prompt.ts` and `content/eval/**` and excludes `content/eval/scoreboard.jsonl`; the fork condition on the `smoke` job; `--smoke --gate --report eval-report.md` in the smoke command and `--record` in the nightly one; `DATABASE_URL: memory://`; `contents: write` only in the `nightly` job; and `<!-- workbot-eval -->` in the comment step.

## F-52 Prompt: name a source by its title and path

**Goal**

The eval's knowledge cases want each answer to name its source as the document's title and path, such as "Returning an item (faq/returns)". The system prompt only says "name the document you used", so an answer gives a title, a path or neither. Change the Sources paragraph so it asks for the title and the path, with that example, and nothing else in the prompt.

**Acceptance criteria**

- [ ] The Sources paragraph of `SYSTEM_PROMPT` asks for every document the answer relies on to be named by its title and its path in parentheses, with the example `Returning an item (faq/returns)`
- [ ] The other 3 parts (who WorkBot is, Safety and Style) are unchanged, and the prompt stays under 200 words
- [ ] The pull request's CI eval comment (F-51) passes, and the description quotes its chat mean beside the baseline's in `content/eval/scoreboard.jsonl`

**Constraints**

- Changes only `src/lib/system-prompt.ts` and `src/lib/system-prompt.test.ts`.
- No new dependency. Don't change the eval cases or the judge. If CI shows a hard failure that is a bug in a case rather than in the prompt, stop and say which case, so the maintainer fixes the case in its own commit.

**Related code and docs**

- `src/lib/system-prompt.ts`: `SYSTEM_PROMPT` and its 4 parts
- `content/eval/golden.json`: the knowledge cases' criteria, "Names the ... document (faq/...) as its source"
- `src/lib/knowledge-tools.ts`: the tools return each document with its title and path
- `docs/routing.md`: the gate and the scoreboard

**Test**

Write the test first in `src/lib/system-prompt.test.ts`: the Sources paragraph contains "title" and "path" and the example `Returning an item (faq/returns)`; the Safety and Style paragraphs equal their current text; the prompt stays under 200 words.
