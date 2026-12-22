# The brain

What stays true from task to task about WorkBot: what it is for, why it was built this way,
who the customer is, and how we write. It is for the agents and engineers who build WorkBot.
Only this index is read up front (OpenCode loads it as an instruction; the other CLIs
read it first, as `AGENTS.md` says). Open a note by its path when the task needs it, and
cite the note you relied on.

The brain is not the knowledge base. `content/knowledge/` holds Fieldstone Supply's own
documents, which WorkBot's assistant answers from. The assistant never reads the brain.

## Index

| Note                                                             | What it holds                                                               | Reviewed   |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------- | ---------- |
| [product/workbot.md](product/workbot.md)                         | WorkBot's surfaces, who uses each one, and what WorkBot does not do         | 2026-12-17 |
| [architecture/decisions.md](architecture/decisions.md)           | The decisions D1 to D20: what, why, the cost, how to reverse it, and when   | 2026-12-22 |
| [architecture/principles.md](architecture/principles.md)         | The 7 principles, each with a test for a reviewer, and the 4 questions      | 2026-12-22 |
| [customers/fieldstone-supply.md](customers/fieldstone-supply.md) | The customer's teams, its documents, and what it asked for and was promised | 2026-12-17 |
| [style/writing.md](style/writing.md)                             | How we write prose: docs, tickets, PRs and commit messages                  | 2026-12-17 |
| [style/code.md](style/code.md)                                   | How we write code, in brief, with links to the full rules                   | 2026-12-17 |

For how WorkBot runs, read [`docs/architecture.md`](../docs/architecture.md); for a design
built from the same parts, [`docs/design/brief-a.md`](../docs/design/brief-a.md); for
what a fleet of 50 agents taught about writing tasks, [`docs/fleet.md`](../docs/fleet.md); for
the three agent frameworks compared on one agent, [`docs/frameworks.md`](../docs/frameworks.md).

**Archive:** none yet. `brain/archive/` is created when the first note moves there.

## Retention

- Review each note at least once a month: read it beside the files it links, fix what
  changed, and set its Reviewed date in the index.
- A note not reviewed for 90 days moves to `brain/archive/`, and its row leaves the index.
- Decisions are never archived. A reversed decision is marked superseded in place, with a
  link to the decision that replaced it.

## Adding a note

1. Check the index first: extend a note that covers the topic rather than adding another.
2. Put it in the folder for its kind (`product/`, `architecture/`, `customers/`, `style/`),
   named in lowercase words with hyphens.
3. Write what stays true, not the state of one task. When a claim comes from code, link the
   file, so the review can read it beside the note.
4. Add its row to the index with today's date as Reviewed.

A new decision goes in `architecture/decisions.md` with the next number.
