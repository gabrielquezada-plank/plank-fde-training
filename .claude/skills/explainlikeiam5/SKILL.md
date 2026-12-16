---
name: explainlikeiam5
description: Explains anything about WorkBot in plain "explain like I'm five" words, such as a ticket (WB-N), a feature, a page, a command or a piece of code, reading Linear, the backlog, the git history and the code first. For a ticket, it covers what it is for, what was built, how it works, how to test it and what is left. Use when the user runs /explainlikeiam5 <anything>, asks for a simple or ELI5 explanation, or has doubts about a ticket. /pr-loop and /feature-dev run it as `/explainlikeiam5 entry WB-N` to keep docs/explain-like-five.md.
argument-hint: "<anything: WB-N, a feature, a question, a file> | entry WB-N"
---

# Explain like I'm five

What to explain: `$ARGUMENTS`

- **Empty:** ask what to explain, and stop.
- **Starts with `entry`** (`entry WB-N`): the file mode. Only `/pr-loop` and
  `/feature-dev` use it. See [The file](#the-file).
- **Anything else:** explain it in the chat. Change no files.

## Read before you explain

Never explain from memory. Read what the question touches, and say only
what these show:

- **A ticket (`WB-N`, any case):**
  - Linear (team WorkBot, key WB): `get_issue` for the description, the
    acceptance criteria, the status and the linked PRs, and `list_comments`
    for the **Implementation notes** comment, if there is one.
  - The backlog: its section in `docs/backlog.md`.
  - The commits: `git log --grep "(WB-N)"`. No commit means not built yet.
  - The PR: `gh pr view <n>`, for "How it was tested", the live calls and
    their cost, and what was left out.
  - The code: the files those commits changed (`git show --stat <sha>`).
    Read the main ones, not every file.
- **A feature, page, command or question:** find it in the code first, with
  grep or the folders listed in AGENTS.md. Then look up the ticket that
  built it, with `git log -S` or `git log --grep`, and read that ticket as
  above.
- **A file or function:** read it, and the tests beside it.

If a source can't be read (Linear is down, a PR is missing), say which one,
and explain from the rest.

## The style

The reader is smart but new to the project and its jargon.

- **Lead with one picture.** Start with the title in bold, then a simple
  everyday picture in brackets, such as **Tools (giving it hands).** The
  picture is a short noun phrase a child would get: a phone, a rulebook, a
  filing cabinet, a sticky note.
- **Use everyday words.** When a real name matters, such as a command, a page
  address, a table or a file, put it in backticks and say what it is in the
  same sentence.
- **Be concrete.** Use real numbers and examples ("up to 8 rounds", "20
  messages in 5 minutes"), not words like "robust" or "seamless".
- **Be honest** about what isn't done: not merged, not built, not checked
  live, or a part left for later.
- **No emoji.**

## Explaining a ticket

Use these parts, in order. Keep each one short, and leave out a part that
has nothing to say.

1. **Title (picture).** Two to four sentences: what it lets people do, and
   why it matters.
2. **Where it stands.** Built and merged (with the PR), in progress, or not
   built yet. Name any box that is still unticked.
3. **What was built.** The visible parts first, such as pages, buttons,
   commands and messages. Then the pieces underneath, one line each.
4. **How it works.** A numbered list of steps, each with a bold word and one
   sentence, in the order things happen. Add the file for each step in
   backticks, for the reader who wants to open it.
5. **How to test it yourself.** Exact steps the user can run:
   - Commands, such as `pnpm test src/inngest/watch` or `pnpm dev` and
     `pnpm inngest`.
   - The page to open and what to click.
   - What they should see.

   Flag any step that spends API money, with its rough cost from the PR, and
   point out the free way when there is one.

6. **Decisions and gaps.** Where the build differs from the ticket and why,
   and what is left for later.

For a ticket that isn't built yet, explain what it will do and how it will
be tested from its criteria, and say plainly that none of it exists yet.

## Explaining anything else

Start with the bold title and its picture. Then answer the question in as
few parts as it needs, such as what it does, how it works and how to try
it. Give the file paths in backticks, so the user can open them.

## The file

`/explainlikeiam5 entry WB-N` writes or updates that ticket's entry in
`docs/explain-like-five.md`. It edits only that file and commits nothing; the
calling skill commits the entry with its change.

- **An entry** is the bold title and its picture, then two to five sentences
  on what people can do now and why it matters. It has no ids, no file
  paths, no test counts and no testing steps.
- **Sections:** entries go under a section that groups related work, such as
  `## Requests` or `## Running on its own`, in the order the tickets were
  built. Add a new section only when a ticket starts a new area.
- **Unfinished tickets** go under `## Not built yet`, as one or two
  sentences. When a ticket is finished, move its entry to its section and
  write it out in full.
- **Read first,** as for a ticket above, and never invent a feature or a
  number.
- **Keep the rest of the file as it is.**

Example entry:

> **Tool Loop (using its hands by itself).** Now WorkBot can decide on its own:
> "I need the calculator, then I'll answer." It can use several tools in a
> row, up to 8 rounds, and runs tools at the same time when it can. Each tool
> use shows dimmed in the chat.
