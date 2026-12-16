---
name: explainlikeiam5
description: Explains WorkBot features, tickets or code in a plain "explain like I'm five" style, and keeps docs/explain-like-five.md up to date with one entry per finished ticket. Use when the user asks for a simple or ELI5 explanation, runs /explainlikeiam5 [topic or WB-N], or when /pr-loop or /feature-dev add or update a ticket's entry.
argument-hint: "[topic, WB-N or nothing]"
---

# Explain like I'm five

Arguments: `$ARGUMENTS`, which is a topic, a ticket (`WB-N`) or nothing.

- **A topic or a question:** answer it in the chat, in the style below. Change
  no files.
- **A ticket (`WB-N`):** write or update that ticket's entry in
  `docs/explain-like-five.md` (see [The file](#the-file)), then show the entry
  in the chat.
  - A ticket that isn't built yet gets the short "Not built yet" entry. Not
    built means no commit ends with `(WB-N)`.
  - A built ticket gets its full entry, moved out of "Not built yet".
- **Nothing:** bring the file up to date.
  - Every ticket that is Done in Linear (team WorkBot, `list_issues`) should
    have an entry.
  - The "Not built yet" section should hold only open tickets.
  - Add, move or fix entries, then say what changed.

Linear: team WorkBot, key WB. Ticket ids go only at the end of commit
subjects, as `(WB-N)`. In the file, name each entry by its ticket's title,
never its id.

## The style

The reader is smart but new to the project and its jargon. Explain what the
feature does for the people who use WorkBot, not how the code works.

- **One picture per feature.** Start with the ticket's title in bold, then a
  simple everyday picture in brackets: **Tools (giving it hands).**,
  **Research Chain (doing homework).** The picture is a short noun phrase a
  child would get: a phone, a rulebook, a filing cabinet, a sticky note.
- **Two to five short sentences after it.** Say what you can do now and why it
  matters. Use everyday words. When a real name matters, such as a command, a
  page address or a model name, put it in backticks and say what it is in the
  same sentence.
- **Concrete over abstract.** Use real numbers and examples ("up to 8 rounds",
  "at most 20 notes a day", "answered 200 dollars") rather than words like
  "robust", "seamless" or "efficient".
- **Steps as a numbered list,** but only when the feature really works in
  steps. Give each step a bold word and one sentence.
- **Be honest about what isn't done:** not merged, not built, or a part left
  for later.
- **Leave out** ids, file-by-file detail, test counts and emoji.

Example:

> **Tool Loop (using its hands by itself).** Now WorkBot can decide on its own:
> "I need the calculator, then I'll answer." It can use several tools in a
> row, up to 8 rounds, and runs tools at the same time when it can. Each tool
> use shows dimmed in the chat.

## The file

`docs/explain-like-five.md` holds one entry per ticket, in the style above.

- **Sections:** entries go under a section that groups related work, such as
  `## The website`, `## Requests` or `## The brain`, in the order the tickets
  were built. Add a new section only when a ticket starts a new area.
- **Unfinished tickets** go under `## Not built yet`, as one or two sentences
  about what the ticket will do. When the ticket is finished, move its entry
  to its section and write it out in full.
- **A ticket built inside another one** gets its own entry, and says what it
  was built with.
- **Write only what the record shows:** the ticket's acceptance criteria, its
  commits and the code. Read them first, with `get_issue` and
  `git log --grep "(WB-N)"`; `docs/backlog.md` has the criteria too. Never
  invent a feature or a number.
- **Keep the rest of the file as it is.**

## When other skills run it

The workflow skills run this skill with the Skill tool (`/explainlikeiam5 WB-N`)
instead of writing entries themselves, so these rules apply every time:

- **`/pr-loop`** runs it in its **build** step for the full entry, so the
  entry ships in the same PR as the feature.
- **`/feature-dev`** runs it after the build, and again when a review fix
  changes what the feature does.

When another skill runs it, it edits only `docs/explain-like-five.md`: no
commit, and no other file. The calling skill commits the entry together with
the change that needed it.
