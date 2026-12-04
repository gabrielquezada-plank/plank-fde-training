---
name: pr-loop
description: Ship one small change as one timed pull request, from branch to merge, without stopping. Only the user starts it, with /pr-loop <what to build>.
disable-model-invocation: true
allowed-tools: Bash(gh pr merge:*)
---

# PR loop

Ship `$ARGUMENTS` as one pull request and merge it once every gate passes.
Run the steps in order without stopping to ask. Stop and report only if a gate
fails twice or the change turns out bigger than one small PR.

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
7. **merge**: `gh pr merge --merge` (a merge commit, so commits reach `main` as
   written), then `git switch main && git pull --ff-only`.

Then append to the PR description, keeping the body `--fill` wrote:

```
## Time from branch to merge: <total>

- <step>: <duration>   (one line per step, from $L)
```

Report the PR link and the time. The preview is behind Vercel's login, so say
the user should look at it if the change is visual.
