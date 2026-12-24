# Configuration

What a deployment does lives in files the code reads at start, not in code.

## The files, and the order they're read

1. **`content/defaults.json`:** the product's defaults, which are every task's routes and
   how long a cached page is kept.
2. **`content/customers/<CUSTOMER>.json`:** the customer: its name, its assistant, its
   teams, where documents are filed, and `settings` that override the defaults field by
   field.
3. **The environment:** `CUSTOMER` names the customer's file, and `ROUTES` puts a route
   first among a task's routes. `resolve` in `src/lib/settings.ts` holds this order;
   [`routing.md`](routing.md) has the details.
4. **`content/rules.rules`:** the product's rules, which name no team.
5. **`content/customers/<CUSTOMER>.rules`:** the customer's rules, read after the product's.
   This file is optional.

Every file is parsed at start. A wrong file stops the app with the file, then the field or
the line and column.

## The rules language

A rule cleans a record before the model reads it. It runs on a ticket, a contact or an
invoice, its conditions must all hold, and its actions change fields. Rules run in order,
and each rule sees the record as the rules before it left it. `applyRules` in
`src/lib/rules.ts` runs them, and every change is kept in the row's `applied`.

The rules are written in a small language rather than JSON, so they read well in a diff
and a model can write one line. One grammar checks a person's line and a model's:

- **`parseRules`** in `src/lib/rule-language.ts` turns a file into the rule objects the
  engine runs. A typo fails with its line and column.
- **`printRules`** writes a table back as the language. What it prints parses back to the
  same table.
- **The grammar checks the form; the schema in `rules.ts` checks the meaning:** every id
  is unique across the product's and the customer's files, every routed team is the
  customer's, every pattern is a valid regular expression, and the product's rules set
  no team.

### The grammar (EBNF)

Words in quotes are terminals. `ident` and `string` are lexical, so their characters are
matched exactly. The rest are syntactic: spaces, line breaks and comments may come between
their parts.

```ebnf
file       = { rule } ;
rule       = "rule" ident "on" kind when do ;
when       = "when" condition { "and" condition } ;
do         = "do" action { "and" action } ;

condition  = ident "matches" string
           | ident "missing"
           | ident "over" number ;

action     = "set" ident string
           | "normalize" ident
           | "derive" "company" "from" "email"
           | "flag" ident ;

kind       = "ticket" | "contact" | "invoice" ;

ident      = lower { lower | digit | "-" | "_" } ;   (* not a keyword *)
keyword    = "rule" | "on" | "when" | "do" | "and" | "matches" | "missing"
           | "over" | "set" | "normalize" | "derive" | "flag" | "from" ;
string     = '"' { char } '"' ;
char       = "\" any | any - ( '"' | newline ) ;
number     = digit { digit } [ "." digit { digit } ] ;
comment    = "#" { any - newline } ;
```

- **A keyword is a whole word.** `on` is a keyword, but `online` is a name. A keyword can't
  be a name: `rule do on ticket` fails.
- **Inside a string,** `\"` is a quote and `\\` is a backslash. Any other escape keeps its
  backslash, so `"\d"` is the pattern `\d`. The printer escapes every quote, and a backslash
  only before a quote, a backslash or the closing quote, so `\d` prints as `"\d"`, as a person
  writes it, and parses back the same.

### Each production, by example

```text
# A comment runs to the end of its line.

# rule <id> on <kind> when <conditions> do <actions>
rule phone-e164 on contact
  when phone matches "(\d\D*){7,}"     # a field matches a regular expression
  do normalize phone                   # the phone becomes E.164

rule company-from-email on contact
  when company missing                 # a field is null, undefined or empty
   and email matches "@[^@]+\.[a-z]+$" # "and" joins conditions
  do derive company from email         # a company named after the domain

rule invoice-over-5000 on invoice
  when total over 5000                 # a number greater than 5000
  do flag total                        # wait for a person; changes no field

rule route-finance on ticket
  when team missing and title matches "\b(invoices?|refunds?)\b"
  do set team "finance"                # sets a field to a value
```

A rule may span as many lines as it likes. The files keep one rule to a block: the first
line names it, then a `when` line and a `do` line.

## Adding a rule

1. Write it in `content/rules.rules` if it names no team, or in the customer's `.rules`
   file if it routes to one of its teams.
2. Run `pnpm test src/lib/rule-language src/lib/rules`. The files are parsed there, as
   they are at start.
3. Start the app. A typo stops it with the file, the line and the column.

## Proposing a rule

A model can write a rule too, because the language is short and the parser checks it.
Configuration then becomes a place where the agent does safe work: it proposes, WorkBot
checks, and a person approves.

```sh
pnpm rule "Tickets whose title mentions a duplicate charge belong to finance"
pnpm rule "..." --approve
```

1. **The model proposes one line.** `proposeRule` in `src/lib/rule-proposal.ts` sends the
   model the grammar, the fields of each kind of record, the customer's teams and the
   rules so far, and asks for the rule alone.
2. **WorkBot checks it.** The answer is trimmed and never repaired. If it doesn't parse,
   repeats an id or names a team the customer lacks, it goes back to the model once,
   with the error. A second bad line is refused with both errors, and the command exits
   with an error.
3. **A dry run shows what it would change.** `dryRun` applies the rule alone to up to 100
   stored records of its kind, as the rules already shaped them, and prints each change,
   such as `#162: team null → "operations"`. It writes nothing, and "Would change 0" is a
   valid answer.
4. **A person approves.** Only `--approve` writes. It appends the printed rule to the
   customer's file, `content/customers/<CUSTOMER>.rules`, after checking that the whole
   table still loads, so a write never leaves a file that stops the app. The next start
   applies it. The command doesn't commit: the person reviews the diff and commits it.

It runs on the Claude Code CLI (the subscription) by default. `--provider anthropic` runs
the `generate` task's route on the API key, which is one or two Haiku calls.

## Entities from descriptions

A new kind of record, such as a vendor, is a short description in `content/entities/`,
not code written by hand. `pnpm generate` turns each description into its files, so a
second entity needs only its description.

```json
{
  "name": "location",
  "plural": "locations",
  "label": "Locations",
  "access": "employee",
  "fields": [
    {
      "name": "name",
      "label": "Name",
      "type": "text",
      "required": true,
      "max": 120
    },
    {
      "name": "kind",
      "label": "Kind",
      "type": "choice",
      "options": ["warehouse", "store"],
      "default": "warehouse"
    },
    { "name": "dock_doors", "label": "Dock doors", "type": "number" }
  ]
}
```

- **The schema:** `Entity` in `src/lib/entity-model.ts`.
  - A field is `text` (with an optional `max` and `multiline`), `number` or `choice`
    (with `options`). It may be `required` or have a `default`.
  - The schema refuses what the generator can't handle: no required field, a name that
    repeats, a field named `id` or `created_at`, a choice's default outside its options,
    and a key it doesn't know.
- **What it writes** for an entity, such as `vendor`:
  - `src/lib/entities/vendor.ts`: the Zod schemas and the queries;
  - `vendor-actions.ts` beside it: the form's action;
  - the API route with its `types.ts` and a test. The test creates a record from the
    required fields and is refused without the first one, naming it;
  - the page, with the list and a form.
- **Two indexes** the hand-written code imports:
  - `src/lib/entities/tables.ts`, which `src/lib/schema.ts` runs last. It imports
    nothing, because an entity's module imports the database, which imports the schema;
  - `src/lib/entities/pages.ts`, which the admin and main navigation read.
- **Where files go:** `access` decides.
  - An `employee` entity's page is `/admin/<plural>` and its API `/api/admin/<plural>`,
    so one check on the admin prefixes covers them.
  - A `customer` entity's are at the root, `/<plural>` and `/api/<plural>`.
- **Adding a field** touches one file, the description. The generator writes an
  `add column if not exists` for every field, so the new column reaches a database that
  already has the table. A field with a `default` fills the rows already there with it.
  **A required field added to an entity that has rows needs a default**: without one,
  those rows stay null and the generated read refuses them.
- **Never edit a generated file.** Each starts with `// Generated from content/entities/`.
  `pnpm generate --check` regenerates them in memory and fails when a file differs, is
  missing, or has no description. `pnpm check` runs it, so CI catches a hand edit.
- **Keep the irregular parts in the generator.** When a description seems to need a
  condition of its own, the generator needs a new field type instead.

## The check, as a task graph

`pnpm check` runs 9 tasks through [Turborepo](https://turborepo.dev), as `turbo.json`
declares them. They run in parallel, and a task whose inputs didn't change is restored from
`.turbo/` instead of run.

- **The root's 6:** `generate:check`, `lint`, `format:check`, `typecheck`, `test`, `build`.
- **The site's 3:** `lint`, `typecheck`, `build`.
- **One order matters:** each `build` waits for its `typecheck`, because `next typegen` and
  `next build` both write `.next`. `generate:check` only reads, so it runs beside the rest: a
  stale generated file still fails the check.

| Run                                   | Time   |
| ------------------------------------- | ------ |
| The same work as a sequential chain   | 51.2 s |
| Cold: every task runs (`--force`)     | 45.2 s |
| Warm: nothing changed, all 9 restored | 0.11 s |

One run each on an Apple M3 with 8 cores and 24 GB, with the Next.js compiler cache warm, so
a machine's first build takes longer. Cold gains little because the test suite is most of
the work: 35 s alone, 45 s when it shares the cores with the other tasks. The gain is in what
doesn't run again.

**What makes a task run again:**

- **A file.** A root task reads every file git tracks or would track, docs and `site/`
  included, because tests read the docs. So any edit reruns the root's tasks, and an edit
  outside `site/` leaves the site's 3 restored, unless it changes `turbo.json` or a
  dependency.
- **`.env.local`,** for a build. Git ignores it but `next build` reads it, so `turbo.json`
  names it. Only its hash is kept.
- **A variable listed in `turbo.json`:** `CUSTOMER`, `DATABASE_URL`, `ROUTES` and `OUTAGE`, so
  another tenant is another run. A task can't see a variable that isn't listed (strict mode),
  so an unlisted one can't change a result that is then replayed.

A failure is never cached. What the hash can't see is the machine: the ffmpeg and browser
tests skip when the program is missing, and that pass is replayed after you install it. Run
`pnpm check --force` then, and after changing Node. CI keeps a cache of its own, so a local
skip never reaches it.

## When to split the repository

Not yet. WorkBot is one deployable, plus a small public site that shares no code with it.
**A package with one reader is a layer, not a boundary**: it adds a manifest and a build
order, and no one else gains.

**The trigger** is a second app that needs WorkBot's code, or a second consumer of one of its
modules. Then adopt this layout, in one move:

```text
apps/
  web/        the Next.js app: today's src/app, src/components, src/inngest
  site/       today's site/
packages/
  <name>/     only the module with 2 readers, such as the rules engine
content/      stays at the root, read by every app
turbo.json    stays; the root's tasks become apps/web's
```

- An app imports a package by its name (`@workbot/rules`), never by a path into it, and a
  package never imports an app.
- Each app and package has its own `AGENTS.md`, saying what it is for and what it may import.
- There is still one lockfile, one `pnpm check` and one CI.
