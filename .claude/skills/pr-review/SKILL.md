---
name: pr-review
description: Review a pull request or the current branch with the bug-hunter, performance-reviewer, security-reviewer and brief-reviewer agents, and merge their findings into one review with a verdict. Use when the user runs /pr-review [number] [model] or asks for a review of a pull request or branch.
argument-hint: "[pull request number] [haiku|sonnet]"
---

# PR review

Arguments: `$ARGUMENTS` (empty means no pull request number was given).

## 1. Pick the diff command

The arguments are an optional pull request number (digits only), then an
optional model, `haiku` or `sonnet`. If they are anything else, stop and ask
for a pull request number: it goes into a shell command that the reviewers
run. A model, when given, is passed as `model` on every reviewer's Agent call,
overriding the agents' own; the fleet's queue runs `/pr-review <n> haiku`.

- With a pull request number `<n>`: `gh pr diff <n> --exclude pnpm-lock.yaml`
- Without one: `git diff main...HEAD -- . ':!pnpm-lock.yaml'`

The lockfile is left out because it is long and generated, and every reviewer
reads the whole diff.

Do not run the diff command yourself; the reviewers do. Run only this size
check, which prints counts and no code:

- With `<n>`: `gh pr view <n> --json additions,deletions,changedFiles`
- Without: `git diff --shortstat main...HEAD -- . ':!pnpm-lock.yaml'`

If additions plus deletions exceed 1000 lines, say so and stop: that is more
than one pull request's worth, and a review costs about three passes over the
diff. If the range is empty, say there is nothing to review and stop.

## 2. Run the reviewers

Start `bug-hunter`, `performance-reviewer` and `security-reviewer` in parallel,
in one message. Give each the same prompt:

> Review the diff that `<command>` prints. Run it yourself. The files on disk
> may be from another branch, so trust the diff for what changed, and read
> files only for context.

With a pull request number, start `brief-reviewer` in the same message, with:

> Review pull request #<n> against the issue it closes.

Pass nothing else: no summary of the change and no opinion of your own, so
each reviewer judges the code fresh.

## 3. Write one review

Merge what the reviewers reported, and nothing else. Do not add findings
of your own, and do not drop one because you disagree; every item must trace
back to a reviewer.

- Group findings under **Critical**, **Important** and **Minor**. Critical
  breaks the app, loses data or exposes it; Important is a real bug, slowdown
  or risk with a narrower trigger; Minor is the rest. Leave out empty groups.
- Merge duplicates: when two reviewers report the same `file:line` problem,
  write it once and name both reviewers.
- Write each finding as one bullet: `file:line`, the problem, the one-line fix,
  and the reviewer in brackets, such as `[security]`.

When the brief reviewer ran, add a **Brief** section after the findings: its
criteria, one line each with their status, and any item it left for a person.

Report findings only. If no reviewer found anything, say so in one sentence.

End with one line:

- `Verdict: approve` when there is nothing Critical or Important, or
- `Verdict: request changes` otherwise.

That line is the review's last, exactly as written, with nothing after it:
the fleet's queue reads it.
