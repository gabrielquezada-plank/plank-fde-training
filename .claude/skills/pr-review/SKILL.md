---
name: pr-review
description: Review a pull request or the current branch with the bug-hunter, performance-reviewer and security-reviewer agents, and merge their findings into one review with a verdict. Use when the user runs /pr-review [number] or asks for a review of a pull request or branch.
argument-hint: "[pull request number]"
---

# PR review

Argument: `$ARGUMENTS` (empty means no pull request number was given).

## 1. Pick the diff command

- With a pull request number `<n>`: `gh pr diff <n> --exclude pnpm-lock.yaml`
- Without one: `git diff main...HEAD -- . ':!pnpm-lock.yaml'`

Do not run the command yourself; the reviewers do. The lockfile is left out
because it is long and generated, and every reviewer reads the whole diff.
If `git diff --stat` for the same range shows more than one pull request's
worth of change, say so and stop: a review costs about three passes over the
diff.

## 2. Run the three reviewers

Start `bug-hunter`, `performance-reviewer` and `security-reviewer` in parallel,
in one message. Give each the same prompt:

> Review the diff that `<command>` prints. Run it yourself. The files on disk
> may be from another branch, so trust the diff for what changed, and read
> files only for context.

Pass nothing else: no summary of the change and no opinion of your own, so
each reviewer judges the code fresh.

## 3. Write one review

Merge what the three reviewers reported, and nothing else. Do not add findings
of your own, and do not drop one because you disagree; every item must trace
back to a reviewer.

- Group findings under **Critical**, **Important** and **Minor**. Critical
  breaks the app, loses data or exposes it; Important is a real bug, slowdown
  or risk with a narrower trigger; Minor is the rest. Leave out empty groups.
- Merge duplicates: when two reviewers report the same `file:line` problem,
  write it once and name both reviewers.
- Write each finding as one bullet: `file:line`, the problem, the one-line fix,
  and the reviewer in brackets, such as `[security]`.

Report findings only. If no reviewer found anything, say so in one sentence.

End with one line:

- `Verdict: approve` when there is nothing Critical or Important, or
- `Verdict: request changes` otherwise.
