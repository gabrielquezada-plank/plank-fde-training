# Configuration

What a deployment does lives in files the code reads at start, not in code. This page is
for the person making the next change. Start with the how-to you need; the reference below
explains each part. The decision is D23 in
[`brain/architecture/decisions.md`](../brain/architecture/decisions.md).

**Three kinds of thing, kept apart:**

- **Schemas** say what can exist: `Customer` in `src/lib/customer.ts`, `Settings` in
  `src/lib/settings.ts`, the rules' grammar, `Entity` in `src/lib/entity-model.ts`.
- **Configuration** says what this deployment does: the files in `content/`.
- **Code** says how to carry the configuration out. It names no customer and no team.

| To do this                | Change                                  | Then run                   |
| ------------------------- | --------------------------------------- | -------------------------- |
| Bring up a tenant         | `content/customers/<id>.json`, `.rules` | `CUSTOMER=<id> pnpm build` |
| Add a rule                | a `.rules` file, by hand or `pnpm rule` | `pnpm test src/lib/rules`  |
| Add an entity, or a field | `content/entities/<name>.json`          | `pnpm generate`            |

## How to bring up a tenant

A tenant is a build: pages prerendered at build carry its name, so each tenant is built and
started with its own `CUSTOMER`.

1. Copy `content/customers/harbor-dental.json` to `content/customers/<id>.json`. The id is
   lowercase words joined by hyphens, such as `alder-print`.
2. Change every value. The ones that are easy to get wrong:
   - **`filing.kinds`** names a team for all 5 kinds: `invoice`, `email`, `letter`, `job` and `contract`.
   - **`departments`** keeps Finance, IT, Operations, People and Support beside the tenant's
     own. They own the documents in `content/knowledge/`, which every tenant shares today.
   - **`alerts` and `handOffs`** name a team each: the one that hears WorkBot's alerts, and the one that
     looks after customers and gets the conversations [handed to a person](channels.md#hand-offs).
   - **`color` and `icon`** come from the lists in `src/lib/customer.ts`.
   - **`numbers`** is optional: WorkBot's own phone numbers, such as
     `{ "whatsapp": "+15105550100", "sms": "+15105550101" }`. With one, "Continue on your phone" in the
     chat links to that app. They are numbers of the Twilio account in [SMS and WhatsApp](#sms-and-whatsapp).
   - **`settings`** holds only what differs from `content/defaults.json`. Leave it out if
     nothing does.
3. Optional: write its routing rules in `content/customers/<id>.rules`
   ([how to add a rule](#how-to-add-a-rule)).
4. Choose its database. 2 tenants can share one `DATABASE_URL`: every row carries its tenant, and
   Postgres shows each deployment only its own ([how](#tenants-in-one-database)). Give a customer a
   database of its own when it must hold against someone with the credentials. To try it, use
   memory:

   ```sh
   CUSTOMER=<id> DATABASE_URL=memory:// pnpm build
   CUSTOMER=<id> DATABASE_URL=memory:// pnpm start
   ```

5. **Check it worked:** the home page's button says "Ask" and the assistant's name, and
   `/requests/new` offers the tenant's teams. A wrong value stops the build and names the
   field, or the rule and the teams it could have used.
6. To deploy it, make a second deployment with its own `CUSTOMER` and `DATABASE_URL`, and its
   own `GITHUB_REPO` and `GITHUB_TOKEN` if it has tickets.

## How to add a rule

**By hand:**

1. Pick the file: `content/rules.rules` if the rule names no team, or the customer's
   `.rules` file if it routes to one of its teams.
2. Add the rule at the end. Rules run in order, so a later rule sees what the earlier ones
   changed. [Each production, by example](#each-production-by-example) shows the forms.

   ```text
   rule route-pallets on ticket
     when team missing and title matches "\bpallets?\b"
     do set team "operations"
   ```

3. For a product rule or one of Fieldstone's, add its id to the lists in `src/lib/rules.test.ts`
   and `src/lib/rule-language.test.ts`. They name every rule, so none is added or lost by
   accident.
4. **Check it worked:** run `pnpm test src/lib/rules src/lib/rule-language`. A typo fails with the
   file, the line and the column. For another tenant's rules, run its build instead.
5. Restart the app. Rules are read at start, and they run on a record when it is next read
   from its source.

**Let the model write it:**

1. Run `pnpm rule "<what the rule should do>"`. It prints the rule and the stored records it
   would change, and writes nothing.
2. If both look right, run it again with `--approve`. The model writes the rule anew, so
   read the line it prints this time too. It goes in the customer's file.
3. Do steps 3 to 5 above, then review the diff and commit it.

It uses the Claude Code subscription by default. [Proposing a rule](#proposing-a-rule) says
how it is checked.

## How to add an entity

1. Copy `content/entities/location.json` to `content/entities/<name>.json` and describe the
   record. At least one field is `required`.
2. Run `pnpm generate`. It writes the table, the queries, the API, a test and the page, and
   adds the page to the navigation.
3. Add the new table's name to the list in `src/mcp/database.test.ts`.
4. **Check it worked:**

   ```sh
   pnpm generate --check
   pnpm test src/app/api/admin/<plural> src/mcp/database
   ```

   A `customer` entity's test is in `src/app/api/<plural>`. With `pnpm dev`, add a record at
   `/admin/<plural>`, or at `/<plural>` for a `customer` entity.

5. Commit the description and the generated files together.

To add a field, edit the description and do steps 2, 4 and 5. A required field on an entity that
already has rows needs a `default`. Deleting a description removes its files at the next
`pnpm generate`, but not its table or its rows.

## The levels, and the order they're read

1. **`content/defaults.json`:** the product's defaults, which are every task's routes,
   how long a cached page is kept, and how many days each kind of row is
   ([Retention](#retention)).
2. **`content/customers/<CUSTOMER>.json`:** the customer: its name, its assistant, its
   teams, where documents are filed, and `settings` that override the defaults field by
   field.
3. **The environment:** `CUSTOMER` names the customer's file, and `ROUTES` puts a route
   first among a task's routes. `resolve` in `src/lib/settings.ts` holds this order;
   [`routing.md`](routing.md) has the details.
4. **`content/rules.rules`:** the product's rules, which name no team.
5. **`content/customers/<CUSTOMER>.rules`:** the customer's rules, read after the product's.
   This file is optional.

A user's preferences would be the next level; they aren't built (see [Not built](#not-built)).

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

## Proposing a rule

A model can write a rule too, because the language is short and the parser checks it.
Configuration then becomes a place where the agent does safe work: it proposes, WorkBot
checks, and a person approves. This is what `pnpm rule` does:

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
- **How much it writes:** `location.json` is 37 lines and becomes 359 lines in 6 files, plus its
  statements in the tables index. A new field touches 1 file, against 10 for a field on the
  hand-written `requests`.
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

## Tenants in one database

The last statements of `src/lib/schema.ts` give every table a `tenant` column and a policy, and
`query` in `src/lib/db.ts` runs each statement as the role `workbot_app` for the deployment's
`CUSTOMER`. A statement that forgets its filter still sees only its tenant's rows, and the
knowledge search is restricted before it ranks.

- **A new table** needs no statement of its own: the loop covers it on the next start. If it has a
  natural key, start that key, and its `on conflict` target, with `tenant`. A row the policy hides
  would still conflict. `src/lib/db.test.ts` fails on a key without it.
- **LangGraph's tables,** which `pnpm frameworks` makes, are covered too. It connects by itself, so
  its address names the tenant (`tenantUrl` in `src/lib/frameworks/langgraph.ts`). It needs a
  direct address, not a pooled one.
- **Rows from before** go to the deployment that starts first on that database. If 2 customers
  already shared one, their rows can't be told apart: move one customer's rows by hand first.
- **Each tenant indexes the knowledge base for itself,** with its own `CUSTOMER`.
- **The database's owner** makes the role `workbot_app` on the first start, so it needs
  `CREATEROLE`, as Neon's owner has. Without it the start fails: have an administrator run
  `create role workbot_app nologin; grant workbot_app to <owner>;` first.
- **What it doesn't stop:** someone with the database credentials, who can name any tenant or
  connect as the owner. Foreign keys also look past the policy.
- **Deploying the change, and going back:** the new code renames `tenant` to `caller` in `traces`
  and `cache` on its first query. Code from before then fails some writes (the rate limit's
  among them) until it is replaced, rather than storing a caller as a tenant. So rolling back to it needs the
  database restored too.

## Users, roles and keys

A caller proves who they are with a key. A service sends it on every request
(`Authorization: Bearer wb_…`); a person exchanges it at `/sign-in` for a 7-day session.

| Role   | May                                                                                         |
| ------ | ------------------------------------------------------------------------------------------- |
| nobody | the home page, the chat with the public's tools, the settings of their own browser's memory |
| viewer | read the requests, the policies, the dashboards page and the admin pages                    |
| agent  | also file and work on requests, use the voice line, review the inbox, sync the tickets      |
| admin  | also delete requests, change the prompts, and add users and keys                            |

**Make the first admin** in the terminal, since `/admin/users` needs one:

```sh
pnpm users add "<name>" --role admin
```

It writes to the database `DATABASE_URL` names, for the customer `CUSTOMER` names, and prints
the key once. A deployment has its own database, so run it once against each. If every admin
key is lost, `pnpm users key "<name>"` issues another.

- **Replace a key:** issue a second one, move to it, then revoke the first. Both work until then.
- **Revoking a key** also ends every session it started, on the next request.
- **What is stored:** a SHA-256 hash of each key and session token, and a key's last 4 characters.
- **Where the check is:** `requireUser(role)` starts every protected page and Server Action, and
  `authorized(request, role)` every route (`src/lib/auth.ts`). The redirect in `src/proxy.ts`
  only looks for a cookie. `src/lib/auth.test.ts` finds every action, route and page on disk,
  and fails when one has no check and isn't on its public list.
- **A generated entity** with `access: "employee"` gets the checks: a viewer reads it and an
  agent adds to it. With `"customer"` it is public.

### Roles in the tools

The model picks which tool to call, so the role is checked inside the tool, not in the prompt.

| Role           | Tools in the chat                                                                                    |
| -------------- | ---------------------------------------------------------------------------------------------------- |
| nobody         | the documents customers may read (`find`, `ls`, `cat`, `grep`), `calculator`, `read_url`, `hand_off` |
| viewer         | the same over every document, `web_search`, `find_ticket`, `find_contact`                            |
| agent or admin | also `save_note`, `file_ticket`, `comment_on_ticket`, and the investigation's tools on a request     |

- **A new tool** names its `access` in `tool()` (`src/lib/tool.ts`): the lowest role that may call
  it, or `"public"`. Without one it doesn't compile.
- **The role travels in the context** (`withTrace` in `src/lib/caller.ts`). Code that sets none
  runs as the public, so forgetting it refuses rather than allows.
- **A command** that runs tools works as an admin, through `asOperator`: whoever has the terminal
  has the database too.
- **A test** gets a role from `actingAs(role, tools)`. Never lower a tool's access to make a test
  pass.
- **What this doesn't stop:** an agent may file and comment, so an instruction hidden in a ticket
  or a web page can make an agent's assistant try. Text from outside is marked as data, which
  helps the model, but only its judgment stops it. No tool asks a person to confirm yet.

### People's own tokens

An agent or admin can connect a GitHub token of their own, so the tickets and comments written
for them carry their name: on `/settings`, or with `pnpm users connect "<name>"`, which asks for
the token or takes it from a pipe, never as an argument. An admin sees who is connected on
`/admin/users` and can revoke it there, or with `pnpm users disconnect "<name>"`.

- **Turn it on:** set `SECRETS_KEY` to the output of `openssl rand -base64 32`, in `.env.local`
  and in each Vercel environment, each with a key of its own. Without it nobody can connect, and
  the rest works.
- **What is stored:** the token sealed with AES-256-GCM (`src/lib/secrets.ts`), bound to its
  tenant, person and provider, with a fingerprint of the key that sealed it. A copy of the
  database doesn't open it. Someone with both the database and the key can.
- **Losing the key** loses the tokens: people connect again.
- **Revoking** deletes WorkBot's copy. The token itself works until its owner deletes it at GitHub.
- **Rotate the key** in 4 steps, with no moment when a token doesn't open:
  1. Move the old value to `SECRETS_KEY_PREVIOUS`, set a new `SECRETS_KEY`, and deploy.
  2. Run `pnpm users reseal` with the same 2 values, that database's `DATABASE_URL`, and once
     for each `CUSTOMER` on it. It can run again after a failure.
  3. Check that it reports no token it couldn't open.
  4. Remove `SECRETS_KEY_PREVIOUS`, and deploy.

### Personal data in errors

A trace holds no prompt or reply, but an error can quote what was sent. `src/lib/redact.ts`
replaces emails, phone numbers, card numbers, US social security numbers, keys and tokens with
labels such as `[email]` before a trace or a failed document is stored, and in the logged errors
of the calls that carry people's text. It knows common formats only: a name, a street address,
or a phone number typed as bare digits passes. Rows stored before this keep their text.

## SMS and WhatsApp

Twilio carries both. Without these settings no message is taken, and a reply fails with "no Twilio
account is configured".

1. In Twilio, get a number for SMS, and a WhatsApp sender or the
   [sandbox](https://www.twilio.com/docs/whatsapp/sandbox).
2. Put them in the customer's file, as `numbers`.
3. Set `APP_URL` (the app's public address), `TWILIO_ACCOUNT_SID` and `TWILIO_AUTH_TOKEN`. The app must
   be reachable without a login, so a Vercel preview won't do.
4. In Twilio, set the webhook for incoming messages of each number, as a POST, to:

   ```text
   https://<your app>/api/webhooks/twilio#rc=2&rp=all
   ```

   The part after `#` asks Twilio
   [to try again](https://www.twilio.com/docs/usage/webhooks/webhooks-connection-overrides) when the
   app answers with an error. By default it only does so when it can't connect, and a message that
   arrives while the database or Inngest is down would be lost. We haven't tried this part on a real
   account.

5. Optional: `TWILIO_TEMPLATE_SID`, a template approved by WhatsApp and with no variables. It is sent
   when a reply is ready over 24 hours after the person wrote. Without one, that reply fails.
6. **Check it worked:** write to the number, and look at `/admin/channels`.

`TWILIO_API_URL` changes Twilio's host: a regional one, or a stand-in for tests.

**STOP** and Twilio's other words (STOPALL, UNSUBSCRIBE, CANCEL, END, QUIT, REVOKE, OPTOUT) silence that
address until it sends START. On SMS Twilio answers those itself, so WorkBot doesn't. What
Twilio, Meta and the law ask for before real customers write is in [`channels.md`](channels.md#going-live),
with how to try it without an account.

## Retention

How long each kind of row is kept, in days, is `retentionDays` in `content/defaults.json`:

| Field           | What goes                                                                                      | Default |
| --------------- | ---------------------------------------------------------------------------------------------- | ------- |
| `traces`        | The record of each model call                                                                  | 90      |
| `measurements`  | The cache's reads and the ticket sync's log                                                    | 30      |
| `documentFiles` | An uploaded document's file, once its run ended: stored, rejected, expired or failed           | 30      |
| `sheets`        | An uploaded spreadsheet, the whole row, from its upload                                        | 30      |
| `conversations` | The server's copy of a chat, from its last message                                             | 30      |
| `senders`       | A phone or Slack account that wrote, from its last message. One that opted out keeps only that | 90      |
| `messages`      | What phones sent and the replies to them, beside the chat's own copy                           | 30      |
| `deadLetters`   | A background run that gave up, from when it did                                                | 30      |
| `events`        | A request's event, once both consumers have read it                                            | 30      |

The copy of a chat reply while it is written (`reply_parts`) has no field: it goes a second after the reply is saved.

**When a contract asks for less,** put the windows that differ in the customer's file, build and
deploy. The others keep the defaults. Harbor Dental keeps traces for 30 days:

```json
"settings": { "retentionDays": { "traces": 30 } }
```

A window is a whole number of days, 1 or more. Anything else stops the app at start. A longer
window works the same way.

`src/inngest/retention.ts` applies them every night at 04:00 UTC, and deletes expired sessions
and the Slack bot's expired state. Its run in Inngest shows how many rows went, by kind. To run it now, send `retention/requested`
from Inngest's dashboard. **What it deletes can't be brought back.** Each deployment deletes its own tenant's
rows only, so every tenant needs its deployment running.

**What it doesn't delete:**

- What WorkBot read from a document. Its record stays in the inbox and on the request, with any
  personal data in it, for a rejected document too.
- The file of a document whose run never ended, such as one still waiting for a reviewer.
- Requests, memories, contacts, tickets, recordings' notes, notifications, cached pages and
  revoked keys, which have no window.
- The database host's backups, which follow the host's own settings.
- One person's data when they ask for it. That is done by hand.

## Not built

- **A user's preferences,** the level after the environment. WorkBot has users now, but no
  setting of their own.
- **Changing a user's role, or removing a user.** Revoke their keys, and add them again under
  another name.
- **Sign-in with a customer's own identity provider.** A person signs in with a key.
- **Several tenants in one deployment.** Each has its own build, though they can share a
  database.
- **Knowledge per tenant.** Every tenant reads the same `content/knowledge/`, and Harbor Dental
  answers from Fieldstone's documents.
- **Merging the routing words.** The title rules in a customer's `.rules` file repeat in
  keywords what its teams' `handles` say in prose. Change one, and check the other.
- **Editing or deleting a record of a generated entity,** or dropping a column. The generator
  lists, creates and adds columns.
- **The `apps/` and `packages/` layout,** until the trigger above.
- **In the data layer:** real webhook deliveries, an alert on a stale copy and cache ages per
  field ([`data-layer.md`](data-layer.md)).
