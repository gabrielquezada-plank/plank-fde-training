---
name: walkthrough
description: Explains WorkBot's engineering to someone technical - the system design, why the folders are the way they are, the trade-offs taken, and where the build differs from the original course and why. Covers everything built so far, or one area, and writes it in a Claude Doc. Use when the user runs /walkthrough [area], or asks for a technical overview, the trade-offs, the system design, or how WorkBot differs from the course. For plain words or a single ticket, use /explainlikeiam5.
argument-hint: "[area: design | folders | trade-offs | course | a topic, such as evals or the data layer]"
---

# Walkthrough

What to cover: `$ARGUMENTS`

- **Empty:** everything built so far, in the parts below.
- **`design`, `folders`, `trade-offs` or `course`:** that part only, in more depth.
- **Anything else** (evals, the data layer, chat): that area only: how it works, the
  trade-off behind it, and how it differs from the course.

Write it in a Claude Doc, not in the chat. Change no files in the repository and make no
paid calls.

## The doc

1. **One doc per area.** Project memory lists the docs written so far, with their links. If
   this area has one, read it and bring it up to date, keeping the reader's own edits and
   comments. Otherwise create one named `WorkBot walkthrough`, with the area after it when
   there is one, and a pending section for each part.
2. **Open it at once,** before the reading below, so the user can watch it fill: give the
   link, and run `open "<link>"` on a Mac.
3. **Fill it a section at a time,** following the Claude Docs tools' own guide. Draw the
   diagram with the doc's diagram support.
4. **Read it back** once it is full, and fix what didn't land.
5. **Save a new doc's link** and its area in project memory. Never commit the link: the
   repository is public. Never change who the doc is shared with.
6. **Reply in the chat** with the link and 2 or 3 sentences: the main point, and what
   changed if the doc was already there.

If the Claude Docs tools aren't there, as in Codex or OpenCode, or they fail, say so and
answer in the chat instead.

## The reader

An engineer who worked on WorkBot and has to explain and defend it. They know what a
queue, an index and a tool call are, so don't define them. Do say what a WorkBot name
refers to the first time, since nobody remembers what D18 was.

## Read first

Never explain from memory. The docs are written after the code, so where they disagree,
trust the code and say that the doc is stale.

| For                         | Read                                                                                           |
| --------------------------- | ---------------------------------------------------------------------------------------------- |
| What runs, and the costs    | `docs/architecture.md`                                                                         |
| Why, and what it cost       | `brain/architecture/decisions.md`, all of it, and `principles.md`                              |
| Folder rules                | `AGENTS.md` and the nested ones, then `git ls-files` to check them                             |
| One area in depth           | its page in `docs/`, then its main files in `src/`                                             |
| What is new or unfinished   | `git log --oneline -30`, `gh pr list`, and the body of each open PR                            |
| Differences from the course | `git grep -in "the course"`, the "Key decision" notes in `docs/backlog.md`, and project memory |

The course's text isn't in the repository. What it asked for is known only from those
notes, so claim a difference only when one of them records it. When a choice is ours but
no note says what the course did, call it our decision, not a difference.

If a source can't be read, say which one and go on with the rest.

## The parts

1. **Where it stands.** What WorkBot is, what is merged, what is open. A few sentences.
2. **System design.** One small diagram, then the path of a chat message and of a
   document, and where the state lives. Explain why each boundary is where it is.
3. **Folders.** Only the ones whose reason isn't obvious from the name: the rule, and what
   goes wrong without it.
4. **Trade-offs.** The 5 to 8 that shaped the system. For each: what we chose over what,
   why, what it costs us today, and what would make us change it. Use the measured number
   where there is one, with its caveat (sample size, one model only). Include decisions we
   reversed, since they show the reasoning best.
5. **Different from the course.** What the course did, what we did, and why. Separate the
   deliberate choices from the things we added and the things we left out.
6. **Weak spots.** What a reviewer would attack, and the honest answer to each.

## Style

- Lead with the reasoning, not an inventory. Skip tickets, PR numbers and file lists unless
  the reader needs one to find something.
- Aim for a 5 to 8 minute read for everything, 2 to 3 for one area. Cut the least
  important item before shortening the explanations of the rest.
- Use tables for short facts only. Reasons go in sentences.
- Give a path in backticks where the reader would want to open the code.
- Tell what was measured from what was assumed.
- No emoji.

End the doc with the areas worth asking for next, in one line.
