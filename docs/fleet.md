# The fleet: what the numbers say

On Day 22, 50 Haiku agents each took one task from `docs/fleet-tasks.md` (issues F-01 to
F-50), worked it in a git worktree or a cloud session, and opened a pull request into
`day-22`. A queue reviewed each one with 4 reviewers, merged it into `day-22` and checked the
branch after each batch. `day-22` reached `main` in #245, and the last task in #247.
`node scripts/fleet.mjs report` prints the headline numbers from GitHub.

## The numbers

| Measure                 | Our run                                                               | The course's reference run |
| ----------------------- | --------------------------------------------------------------------- | -------------------------- |
| Merged                  | 50 of 50, 22 from worktrees and 28 from cloud sessions                | 50, 25 and 25              |
| Throughput              | 49 merges in 3 hours of queue time, about 16 an hour                  | 20.6 an hour               |
| Who merged              | the queue 40, a person 11 (2 trial PRs, then 9 after reading reviews) | the queue 44, a person 6   |
| Second sessions         | 8, of which the queue then merged 2                                   | 17, of which 11            |
| Reverts                 | 1, which was innocent and merged again                                | 1, reinstated              |
| Branch checks           | 11, all passing after the revert; smoke eval between 0.41 and 0.84    | 63 CI runs, 59 passed      |
| Brief to merge (report) | median 1,246 minutes, p90 1,346                                       | median 101, p90 160        |
| Tests                   | about 760 before the fleet, 881 after                                 | 166 to 298                 |

The report's own window, from the first merge to the last, is 22 hours, or 2.3 merges an hour,
because the 2 trial PRs merged the evening before. The queue didn't exist until the next
morning, so every task waited overnight between its pull request and its review. That wait,
not the agents, makes our brief-to-merge 12 times the reference's: all 48 agents had a pull
request within 16 minutes of the full dispatch.

## The person

About 1 hour, from the user's own account: deciding the 9 pull requests the queue left for a
person (send back, widen the brief, or merge as is), merging, and stopping the loop when only
judgment was left. Writing and reviewing the 50 tasks happened the day before, under the task
plan's own ticket. Claude Code fixed 3 of the sent-back pull requests by hand on the person's
say, after their second strike.

## Task shapes that worked

- **One module and its test, with the test named in the brief.** The 39 tasks the queue
  merged for good were nearly all this shape, such as F-08's 502 on unreadable numbers, F-09's
  chat without memories and F-14's bad stored chat.
- **A guard at a boundary.** F-07 (a file whose bytes don't match its type), F-16 (a capped
  calculator expression), F-17 (an invalid entity code point) and F-22 (a bad `--start` URL)
  each merged on their first review.
- **A missing page state.** F-36 to F-41: empty, not-found, error and pending states, each a
  page and its test.
- **Fixing data, not code.** F-29 to F-33 corrected the eval sets and the knowledge base.

## Task shapes that didn't

- **A brief whose "Changes only" list missed a dependent test.** F-10 needed another test's
  PDF fixture to start with `%PDF-`, and F-19 needed `investigate.test.ts` to expect the new
  result. Both agents were right to stop; the brief was widened and they merged.
- **A brief that named a heuristic where the code needed a rule.** F-04 said "when the main
  model throws"; the agent fell back on retryable errors only, which is the right rule, and the
  brief was narrowed after the fact. The mid-stream case it left is #244.
- **Edge cases the brief didn't name.** F-15's stream tracing passed every criterion and still
  had 2 failure paths recorded as success: a cancel with a read pending, and an error with no
  reason.
- **A test that checks the shape, not the truth.** F-35's README test checked that every
  tool was marked paid or free, so a wrong mark on `pnpm chat` passed.
- **Infrastructure, not the task.** The 2 trial PRs, F-01 and F-02, hit a push rule and a
  terminal wrapper the dispatcher got wrong (fixed in #189 and #191). F-45's pull request
  never got a CI run until it was pushed again. F-47's fix session ended without pushing, and
  its reviewer's one finding was wrong.
- **A flaky gate.** The smoke eval scored 0.41 on the first batch and reverted F-11, which had
  nothing to do with answers. The queue now retries a low eval once before it fails a batch.

## The next 50 tasks

1. **One module and its test, and list every test that asserts the old behavior** in
   "Changes only". F-10 and F-19 stopped on exactly that.
2. **Write the rule, not the trigger**, where safety or cost is at stake: name the errors that
   fall back, the inputs that are refused. F-04.
3. **Name the edge cases as criteria** for anything with a lifecycle: streams, retries,
   cancels. F-15.
4. **A test must fail on a wrong answer, not only on a missing one.** F-35.
5. **Trial the dispatcher on 2 tasks, one per lane, before the full run.** Both trial
   failures were in the fleet's own plumbing, and fixing them cost 2 tasks, not 50.
6. **Run the queue with the dispatch**, so a pull request is reviewed within minutes, and
   gate on an eval that can't fail on noise: our 5 cases ranged from 0.41 to 0.84 on batches
   that touched no prompt.
