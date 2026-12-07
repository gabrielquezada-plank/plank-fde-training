---
name: pr-loop
description: Ship one small change as one timed pull request, from branch to a green PR ready for the user to merge. Only the user starts it, with /pr-loop <what to build>.
disable-model-invocation: true
---

# PR loop

Ship `$ARGUMENTS` as one pull request and get it ready to merge. Run the steps
in order without stopping to ask. Stop and report only if a gate fails twice or
the change turns out bigger than one small PR.

**Never merge the pull request.** The user merges every PR by hand on GitHub,
even when CI, the tests and the review all pass. Do not run `gh pr merge`, do
not enable auto-merge, and do not push to `main`.

Time every run. `L=.git/pr-loop.log`; append `$(date +%s) <step>` to `$L` at the
end of each step below (it lives in `.git/`, so it is never committed).

1. **branch**: from an up-to-date `main`, `git switch -c <short-kebab-name>`,
   then `: > $L` and log `branch`.
2. **build**: make the change, following AGENTS.md. Read the relevant guide in
   `node_modules/next/dist/docs/` first.
3. **check**: `pnpm check`. Fix and rerun until it passes.
4. **pr**: commit with an honest message (subject says what changed, body says
   why), push, `gh pr create --fill`.
5. **review**: run the Codex review, the same one `/codex:review` runs:
   `node "$(ls ~/.claude/plugins/cache/openai-codex/codex/*/scripts/codex-companion.mjs | tail -1)" review ""`.
   CI is already running, so this costs no extra time. Fix real findings
   (new commit, rerun from **check**).
6. **ci**: `gh pr checks --watch --interval 2`. CI and the Vercel preview must pass.
   Log `ready`. Stop here: the PR is ready for the user to merge.

Then append to the PR description, keeping the body `--fill` wrote:

```
## Time from branch to ready: <total>

- <step>: <duration>   (one line per step, from $L)
```

Report the PR link and the time, and tell the user the PR is ready for them to
merge on GitHub. Once they have merged it, they can run
`git switch main && git pull --ff-only` (or ask you to). The preview is behind
Vercel's login, so say the user should look at it if the change is visual.
