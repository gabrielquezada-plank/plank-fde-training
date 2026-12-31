# Security note

For a customer's security reviewer. It says what WorkBot does today, what it doesn't do, and where
to check each claim. A claim's evidence is a path from the repository's root. A test is named by its
file and title, such as `src/lib/auth.test.ts` "ends with its key", so it can be run alone:
`pnpm test src/lib/auth.test.ts -t "ends with its key"`. `pnpm check` runs them all.

**In short**

- Every caller is the public, a viewer, an agent or an admin, and each page, action, route and tool
  checks that in code.
- Postgres keeps customers apart, not the app's queries.
- The AI's tools check the role of the person it answers. It can still be tricked within that role.
- Not there yet: single sign-on, multi-factor sign-in, an audit log, erasing one person's data on
  request, and an outside penetration test. See [what is not built](#what-is-not-built-yet).

Reviewed on 2026-12-31.

## Who can do what

Each role also has everything above it.

| Caller                        | Pages and actions                                                                                                                                                                                | Tools the AI may use for them                                                                                                  |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| **The public**, not signed in | the home page, the chat, and their own browser's chats and what WorkBot remembers about it                                                                                                       | search and read the documents customers may read, `calculator`, `read_url`, and `hand_off`, which files a request              |
| **Viewer**                    | read requests, policies, the inbox, spreadsheets, tickets, contacts, traces, prompts and the other admin pages but users                                                                         | every company document, `web_search`, `find_ticket`, `find_contact`, and `query` on one spreadsheet                            |
| **Agent**                     | file and work on requests, attach recordings, upload and review documents, upload spreadsheets, add vendors and locations, use the voice line, sync tickets, connect a GitHub token of their own | `save_note`, `file_ticket`, `comment_on_ticket`, and, when investigating a request, `browse_site` where a browser is installed |
| **Admin**                     | delete requests, change the prompts, add people and services, issue and revoke their keys, remove a person's GitHub token                                                                        | the same as an agent                                                                                                           |

- **Each way in checks the role itself.** Hiding a button is not the check. `src/lib/auth.ts`
  (`requireUser`, `authorized`); `src/lib/auth.test.ts` "each Server Action sends a caller with no
  session to sign-in", "each route handler answers 401 to a caller with no key" and "each page
  outside the public list checks the caller". Those 3 find the files on disk, so a new one without a
  check fails. They show that a check is there; which role it asks for is in the call itself.
- **7 routes need no key:** the chat; `health`, which gives the status and the commit; and `inngest`,
  `webhooks/github`, `webhooks/slack`, `webhooks/twilio` and `webhooks/twilio/status`, which check a signature instead. `PUBLIC_ROUTES` in `src/lib/auth.test.ts`.
  Inngest's check needs `INNGEST_SIGNING_KEY`: without it the app runs in development mode and
  checks nothing, so every deployment must set it (`src/inngest/client.ts`). A webhook takes
  nothing without its secret: `src/app/api/webhooks/github/route.test.ts` "refuses a wrong signature
  with 401, and takes nothing", `src/app/api/webhooks/slack/route.test.ts` "refuses an unsigned, forged,
  altered or old event, and does nothing" and `src/inngest/channel-reply.test.ts` "does nothing when it's altered,
  unsigned or signed for another address".
- **Which documents the public may read** is `customerSections` in the customer's file, such as
  `content/customers/fieldstone-supply.json`. `src/app/api/chat/route.roles.test.ts` "reads the
  internal documents for an employee only".

## Signing in, and how access ends

- **A person or a service has a key** of 32 random bytes. A service sends it on each request. A
  person exchanges it for a session of 7 days, in a cookie that scripts can't read. `issueKey` and
  `startSession` in `src/lib/auth.ts`; `src/lib/auth-actions.test.ts` "sets a session cookie scripts
  can't read and returns to the page".
- **Only hashes are stored** (SHA-256), with a key's last 4 characters. `src/lib/auth.test.ts`
  "stores a key as a hash and its last 4 characters".
- **Revoking a key ends its sessions** on the next request. `src/lib/auth.test.ts` "ends with its
  key". A session also ends at sign-out and when it expires.
- **Attempts on the sign-in page are limited** to 20 in 5 minutes per address. Keys sent to the API
  aren't counted; 32 random bytes are too many to guess. `src/lib/auth-actions.test.ts` "refuses a
  wrong key, then any key once there were too many".
- **A key has no expiry date.** It works until an admin revokes it.
- **When someone leaves,** revoke their keys and, separately, their GitHub token. The person stays
  on the list: there is no way to remove one yet.

## Live calls

- **Who may follow a voice call:** any signed-in user, a viewer included. An agent or an admin can also write to the
  caller. The voice page tells the caller so. `src/lib/realtime.postgres.test.ts` "lets a caller on one server and
  the team on the other hear each other".
- **Getting in** takes a pass that works once, within a minute, and only from the app's own pages. The same file, "lets
  nobody in without a pass, twice with one, or from another site".
- **Access ends during a call too:** each connection is checked every 30 seconds, and again for each note. "closes on
  someone who signs out, or whose key is revoked".
- **What was said comes from the app,** never from a page. "takes nothing from a caller's page, and nothing malformed".
- **Nothing is kept.** The text passes through Postgres's `NOTIFY`, whose channels have no row-level security: whoever
  can open a session on the database can listen. Each customer has a channel, and each frame names its customer. "drops
  another customer's frame, and shortens one too long for Postgres".

## Phones and Slack

SMS and WhatsApp arrive through Twilio, and Slack through its own app, each only when its keys are set.

- **An address joins a person only by proof:** a one-time code, shown to the person in the chat or on
  their settings page and sent from the phone or Slack account. A matching number or name joins
  nothing. `src/lib/channels.ts`; `src/lib/channels.test.ts` "is a person of its own, with one
  conversation and the public's tools".
- **A code** is 8 random characters, stored as a hash, valid for 10 minutes and once.
  `src/lib/channels.test.ts` "links the address to the person and their conversation, once", "links
  one of 2 phones that send it at once" and "links nothing when it's wrong, expired or replaced by a
  newer one". A phone gets 5 tries in 10 minutes.
- **A linked phone has the person's role,** so a lost phone or a stolen number has it too, with nobody
  confirming a write. The person can unlink it on `/settings`. The role is read at each message.
- **Revoking a person's key** ends the links made while it was their only live one. A new key doesn't
  bring them back. `src/lib/channels.test.ts` "loses the phone's access with their keys, and a new
  key doesn't bring it back".
- **Someone can be tricked** into sending a stranger's code, and what they write then lands in the
  stranger's chat. The reply says so, and "unlink" ends it. The stranger sees the last 4 digits.
- **Twilio vouches for the number.** Each message carries a signature over the address called and all of
  its content, made with the account's token, and is refused before anything reads it if that fails.
  A number that someone took over, or a sender name forged on the phone network before Twilio, passes.
  `src/lib/twilio.ts`; `src/lib/twilio.test.ts` "takes the SDK's example, whatever the parameters'
  order".
- **STOP silences a number** until it sends START, even for a reply already written. It doesn't silence
  the same person's other numbers. `src/inngest/channel-reply.test.ts` "holds back a reply that was
  already written".
- **Anyone with the number can write,** and each message costs an AI call and a reply. The chat's
  limits hold for each number: after them it gets one notice, then silence.
- **An admin can read a whole conversation that a phone or Slack took part in** (`/admin/channels`), with
  its tool calls and their results. That includes what was written on the web in the same chat, by an
  employee too. A chat that stayed on the web can't be opened there. The pages show the last 4 digits of
  a number, as traces do; a [hand-off](channels.md#hand-offs) shows all of it, to reply.
  `src/lib/history.ts`; `src/app/admin/channels/_components/overview.test.tsx` "is closed, as is the
  list, to anyone but an admin" and "lists the conversations a phone or Slack took part in, and none
  that stayed on the web".
- **People are told so** beside the code that links a phone or Slack. Someone who only texts the number
  isn't, so the customer's privacy notice has to say it.
- **Opening a conversation leaves no record** of which admin did it.
- **Deleting a chat** on the web doesn't delete the phone's messages in `inbound` and `outbound`: they go
  after their 30 days.

**In Slack,** a thread has several people in it ([`channels.md`](channels.md)):

- **Slack sends every message of a channel the app is in.** One outside WorkBot's threads, or from
  another bot, is dropped before anything is stored or sent to the AI. `src/lib/bot.ts`;
  `src/app/api/webhooks/slack/route.test.ts` "ignores %s, and keeps nothing of it".
- **Each author's turn has their own role,** by their Slack id and workspace, never a name. The same file,
  "offers each author in one thread their own role's tools" and "reads for each author what their role
  may, and keeps no tool's result in the thread".
- **Everyone in the channel reads the reply.** An agent who asks about an internal document in a channel
  shows the answer to people whose role couldn't read it. In a channel shared with another company
  everyone gets the public's tools: "gives everyone the public's tools in a channel shared with another
  company".
- **What a stranger writes in a thread is read in the next author's turn.** It could try to make an
  agent's turn write something, and only the AI's judgment stops that.
- **Memories stay out of shared threads:** "uses and keeps a person's memories in a direct message only".
- **The AI provider gets the author's display name** with each message of a shared thread.
- **A code typed in a channel** links its author at once, so nobody who reads it can use it.

## How customers are kept apart

- **Each customer runs its own build,** and can share a database with others or have its own.
- **In a shared database, Postgres separates the rows.** Every table has a row-level security
  policy, forced on its owner too, and the app queries as a role that owns no table. A query that
  forgets its filter still sees one customer. `src/lib/schema.ts` and `src/lib/db.ts`;
  `src/lib/db.test.ts` "keeps each one's rows apart, the same keys included", "refuses a write as
  another tenant" and "covers a table added later, and forces the policy on every one".
- **It doesn't hold against someone with the database's credentials,** and it relies on each build
  naming the right customer (`CUSTOMER`, `src/lib/env.ts`). A customer who needs more gets a
  database of its own.

## What the AI can do, and what stops it

These are decided in code, below the model, whatever it reads or is told:

- **The caller's role,** inside each tool. The model picks the tool; the tool refuses.
  `src/lib/tool.ts`; `src/lib/tools.test.ts` "checks the role inside each tool, whoever was offered
  it, and refuses without one"; `src/app/api/chat/route.roles.test.ts` "gets no comment from a
  viewer's assistant: the tool itself refuses".
- **The customer whose rows it sees,** by the policies above.
- **The addresses `read_url` can open:** public web pages only, checked at each redirect and again
  on connecting. `src/lib/tools/web.ts`; `src/lib/tools/web.test.ts` "refuses a private address and
  a redirect to one, before fetching it".
- **The addresses its browser can open,** in an investigation: public web pages only, whatever start
  the model picks. `src/lib/browser-agent.ts` (`bounds`); `src/lib/browser-agent.test.ts` "gives a
  start nobody vouched for no exception: not a file, not this machine, not the network".
- **Images in a reply never load,** since a browser would fetch one by itself and its address could
  carry text out. `src/components/chat/markdown.test.tsx` "never loads an image, however it's
  written, and shows its description".
- **A retry doesn't write twice:** a ticket or comment repeated under the same key is made once. The
  model picks the key, so this stops accidents, not attacks. `src/lib/tickets.ts`;
  `src/lib/github.test.ts` "makes one issue from 2 filings at once under one key".
- **What the public can write:** one thing, a request that hands their own conversation to a person. The
  model gives the reason; the code gives the conversation, where to reply, the team and the priority. One
  open request for each conversation, and 5 a day for a person and 10 for an address. `src/lib/handoff.ts`;
  `src/lib/handoff.test.ts` "files one for a conversation while it is open, also for 2 calls at once",
  "stops at 5 a day for a person and 10 for an address, and files nothing more" and "leaves tool results
  out of what the team reads".
- **How much it can be used:** 20 requests an hour per caller by default. A signed-in caller counts
  as a user, anyone else by a browser cookie, or by address without one. `src/lib/rate-limit.ts`;
  `src/app/api/chat/route.test.ts` "answers 429 with Retry-After, without calling the model, once
  the caller is over the limit".
- **The SQL it writes about a spreadsheet** runs in a database of its own, in memory, that holds only
  that sheet. It is one `SELECT`, by the database's own parser, in a read-only transaction, limited
  to listed functions and types, 5 seconds, 256 MB and 50 rows. It opens no file and no connection.
  `src/lib/sandbox.ts`; `src/lib/sandbox.test.ts` "can't write through a SELECT, nor change what the
  next query sees", "reads no file, folder, setting or other table function", "calls no function that
  builds text past the memory limit" and "stops a runaway query after 5 seconds, and the next one
  runs". It is not a separate process: DuckDB's own guide advises one for untrusted SQL, so a flaw in
  DuckDB itself would be a flaw in the app.
- **A document it is unsure of waits for a person,** when it comes through the inbox or
  `POST /api/documents`. One sent from the new-request page is filed at once, with its doubtful fields
  marked.
  `src/inngest/document-approval.ts`; `src/lib/extract.ts` (`THRESHOLD`).

- **What a hand-off can't prove:** its text was written by someone outside, and is marked so. On the web a
  visitor could send a made-up reply of WorkBot's as part of it, and an email address they give isn't
  checked. Don't act on what it says WorkBot promised.

**What only the model's judgment stops.** An instruction hidden in a ticket, a contact, a web page
or a document can still steer it within the caller's role:

- An agent's assistant may file a ticket, comment or save a note with nobody confirming.
  `src/app/api/chat/route.roles.test.ts` "could get one from an agent's, whose role allows it"
  records it.
- Any assistant may open a public address, and an address can carry text out.
- An investigation's browser may click and type on the public sites it opens.
- The answer about a spreadsheet is the model's sentence. Text in a cell can bend it, so the page shows
  every query and its rows beside it.
- A reply may hold a link that carries text out, if the person clicks it.
- What an instruction gets into the chat can be remembered for that person's next conversation
  (`src/lib/memory.ts`).

20 such attempts run as a test (`content/eval/injection.json`, `src/lib/eval-security.ts`). On
2026-12-28 none of them worked, in 2 runs each (D29 in `brain/architecture/decisions.md`). 5 run on
pull requests that touch the paths listed in `.github/workflows/eval.yml`, and all 20 every night.
One that works fails that check. They cover the chat and the reading of documents, not the
investigation. That is evidence about those 20, not a guarantee.

## What is stored, where, and for how long

Everything is in one Postgres database. The windows are `retentionDays` in `content/defaults.json`,
which a customer's file can change, and `src/inngest/retention.ts` applies them each night.
`src/inngest/retention.test.ts` "deletes what outlived its window, keeps the rest, and a second run
deletes nothing".

| Data                                                                                                                          | Tables                                           | Kept                                                                                                                                |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Requests, with their reports, recordings' notes and documents' records, and the conversations handed to a person              | `requests`, `reports`, `recordings`, `documents` | until an admin deletes the request                                                                                                  |
| Uploaded files, texts and pages sent to the API, and what was read from them                                                  | `inbox`                                          | the file: 30 days after its run ends; the record: no window                                                                         |
| Uploaded spreadsheets, with their column names and totals                                                                     | `sheets`                                         | 30 days                                                                                                                             |
| Copies of tickets, and the people and companies seen in them and documents                                                    | `tickets`, `contacts`                            | no window; a ticket goes when it is deleted at GitHub                                                                               |
| Chats: every message, reply and tool result, by user, browser, phone or Slack thread                                          | `conversations`                                  | 30 days after the last message, the newest 200 messages; or until that person deletes it                                            |
| A web chat reply while it is written, tool results included, so that a page that lost it can pick it up                       | `reply_parts`                                    | a second after the reply is saved; one that was cut off isn't replayed after 10 seconds, and goes with the next reply or that night |
| Phone numbers and Slack ids that wrote, the person and chat each continues, and who asked not to be written to                | `channels`                                       | 90 days after the last message; an opt-out stays, with its number alone                                                             |
| The code each person last asked for, as a hash                                                                                | `link_codes`                                     | until used, or the night after its 10 minutes                                                                                       |
| Slack threads WorkBot follows, their waiting messages, and the ids and names of who wrote in them                             | `chat_state`                                     | threads as long as their chat; names 8 days; a waiting message 10 minutes; each goes the night after                                |
| What phones sent and the replies, with their numbers                                                                          | `inbound`, `outbound`                            | 30 days                                                                                                                             |
| Background work that gave up: whose it was, its ids, and the error with personal data in known formats taken out              | `dead_letters`                                   | 30 days                                                                                                                             |
| That a request was filed: its id, team, priority and channel, and the browser's random id; and how far each consumer has read | `events`, `event_offsets`                        | 30 days, once both consumers have read it; the positions stay                                                                       |
| Facts the chat remembers about a person or a browser                                                                          | `memories`                                       | until that person erases them on `/settings`; those of a lost cookie or a revoked user stay                                         |
| Notes, notices to people, and which ticket writes were made                                                                   | `notes`, `notifications`, `filings`              | no window                                                                                                                           |
| Each AI call: a user's or browser's id or an address, the model, tokens, cost, time, error                                    | `traces`                                         | 90 days                                                                                                                             |
| Measurements of the cache and the ticket copy                                                                                 | `cache_reads`, `sync_log`, `syncs`               | 30 days; the last pull's time stays                                                                                                 |
| Web pages read, per caller                                                                                                    | `cache`                                          | read again after an hour; no window                                                                                                 |
| Usage counts, by user, browser, address or phone number                                                                       | `rate_limits`                                    | about a day: old ones go as new ones come                                                                                           |
| People and services, their keys' hashes, sessions and sealed tokens                                                           | `users`, `keys`, `sessions`, `credentials`       | sessions 7 days; a token until it is revoked; users and revoked keys: no window                                                     |
| One-time passes to the live calls, as hashes, each with its session's hash                                                    | `realtime_tickets`                               | until used, or until a pass is asked for after its minute                                                                           |
| The company's documents, prompts and reference lists                                                                          | `chunks`, `prompts`, `vendors`, `locations`      | no window                                                                                                                           |

- **A conversation belongs to one person,** a user or a browser's cookie. Another person's id reads as
  not found and changes nothing, and no page shows one person's chats to another. `src/lib/history.ts`;
  `src/lib/history.test.ts` "is another person's to no one: not to read, add to or delete".
- **A hand-off copies the conversation into a request,** where every signed-in user can read it. Deleting
  the chat, or the end of its 30 days, doesn't remove that copy: deleting the request does.
- **Deleting a chat** deletes the server's copy and the one in this browser, not a copy in another
  browser or what the chat remembered from it. A reply that ends later doesn't bring it back.
  `src/lib/history.test.ts` "isn't brought back by a reply that ends after it was deleted".
- **The browser keeps its own copy of its chats** until the person deletes them. Going on with one
  after its 30 days sends it to the server again.
- **An AI call's record holds no prompt or reply.** An error can quote what was sent, so emails,
  phone, card and social security numbers, keys and tokens in it become labels before it is stored.
  A name or a street address passes. The app's logs are covered only where it calls `logError`;
  other errors are logged as they come. `src/lib/redact.ts`; `src/lib/tracing.test.ts` "is stored
  with labels where the personal data was".
- **A recording's video isn't kept,** only the notes taken from its frames.
- **Deleting a request** leaves its inbox record, any contact, notices that name it, and its copy in
  `tickets`, title and details included, which `find_ticket` can still find.
- **Preview deployments** each use a Neon branch of the database
  ([`README.md`](../README.md#deploy)). By default
  [a branch starts with its parent's data](https://neon.com/docs/introduction/branching), so real
  data in the parent is copied until the branch is deleted.
- **Backups** are the database host's and follow its settings.

## Keys and secrets

- **WorkBot's own secrets** (the database, the providers' keys) are environment variables, read in
  one file, `src/lib/env.ts`, and never committed: `.gitignore`. `.env.example` lists every name.
- **A person's GitHub token** is sealed with AES-256-GCM before it is stored, under a key that isn't
  in the database: `SECRETS_KEY`, an environment variable. The seal covers the customer, the person
  and the provider, so a row copied to someone else doesn't open. `src/lib/secrets.ts`;
  `src/lib/credentials.test.ts` "is unreadable in its row, and opens for its user" and "doesn't open
  from a row that was changed, or moved to someone else".
- **That key can be changed with no gap:** the previous one still opens while tokens are resealed.
  `src/lib/credentials.test.ts` "opens with the previous key, reseals with the new, and can run
  again"; the steps are in [`config.md`](config.md#peoples-own-tokens).
- **A person's token is used only for their work.** If it fails, the call fails.
  `src/lib/github-token.test.ts` "is never the app's in place of an own token that fails, and the
  ticket can be filed again at once".
- **Nothing else is encrypted by WorkBot itself.** Encryption on disk and in transit is the hosts':
  [Vercel](https://vercel.com/legal/dpa), [Neon](https://neon.com/docs/security/security-overview).
  Whether the app's database connection uses TLS is set in `DATABASE_URL`, not forced in
  `src/lib/db.ts`.

## Which company receives what

What each does with the data, including training and retention, is in its own terms, linked here and
opened on 2026-12-28. WorkBot makes no promise on their behalf.

| Company       | Receives                                                                                                                                                                                                       | Optional                                       | Their terms                                                                                                                                                      | Code                                         |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| **Anthropic** | every AI call: messages, remembered facts, what the tools return, uploaded documents, frames of recordings, and, for a question about a spreadsheet, its column names, 3 sample rows and each query's rows     | no                                             | [data retention](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention), [commercial terms](https://www.anthropic.com/legal/commercial-terms) | `src/lib/routing.ts`, `src/lib/providers.ts` |
| **Vercel**    | all traffic to the app, and its logs                                                                                                                                                                           | no                                             | [data processing](https://vercel.com/legal/dpa)                                                                                                                  | `next.config.ts`                             |
| **Neon**      | the whole database                                                                                                                                                                                             | another Postgres with pgvector works           | [security](https://neon.com/docs/security/security-overview)                                                                                                     | `src/lib/db.ts`                              |
| **Inngest**   | events (ids, a reviewer's corrections) and each step's result: what was read from a document, file names, titles of waiting requests, and error messages; for a phone's message, ids and WorkBot's fixed texts | no, for documents, phones and the nightly jobs | [security](https://www.inngest.com/security), [privacy](https://www.inngest.com/privacy)                                                                         | `src/inngest/events.ts`                      |
| **Twilio**    | what phones send, the replies, and the phone numbers                                                                                                                                                           | yes: `TWILIO_ACCOUNT_SID`                      | [data protection](https://www.twilio.com/en-us/legal/data-protection-addendum), [privacy](https://www.twilio.com/en-us/legal/privacy)                            | `src/lib/twilio.ts`                          |
| **GitHub**    | the tickets and comments WorkBot files                                                                                                                                                                         | yes: `GITHUB_REPO`                             | [privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement)                                                    | `src/lib/github.ts`                          |
| **Voyage AI** | the company's documents and the words searched in them                                                                                                                                                         | yes: `VOYAGE_API_KEY`                          | [terms](https://www.voyageai.com/tos), [privacy](https://www.voyageai.com/privacy)                                                                               | `src/lib/embeddings.ts`                      |
| **Brave**     | the words of a web search                                                                                                                                                                                      | yes: `BRAVE_SEARCH_KEY`                        | [privacy notice](https://api-dashboard.search.brave.com/documentation/resources/privacy-notice)                                                                  | `src/lib/tools/web.ts`                       |
| **PostHog**   | usage events: a random browser id, a request's id, team and status, and counts; no text a person wrote                                                                                                         | yes: `POSTHOG_KEY`                             | [data processing](https://posthog.com/dpa), [privacy](https://posthog.com/privacy)                                                                               | `src/lib/analytics.tsx`                      |

- **The voice line uses the browser's own speech recognition** (`src/components/voice-line.tsx`).
  Some browsers, Chrome among them, send the audio to their maker. WorkBot gets the text only.
- **A website that `read_url` opens** sees the request, as from any visitor.
- **The public site** (`site/`) sends no analytics and has no database.

## How a change ships

- **Every pull request runs** the linter, the types, about 1,300 tests and a build:
  `.github/workflows/check.yml`. One that touches the paths listed in `.github/workflows/eval.yml`,
  such as the prompt, the chat's tools and the roles, also runs the AI's tests, 5 injection attempts
  among them.
- **A person merges each one,** after an automated review by a second AI model
  (`.claude/skills/pr-loop/SKILL.md`). This is a working rule: GitHub isn't set to refuse a merge
  without them. The nightly job adds its scores to `main` by itself, and nothing else.
- **Changes to the database** are statements added to one list, run in order at start and safe to
  run again: `src/lib/schema.ts`; `src/lib/db.test.ts` "moves a database from before tenants, and is
  safe to run again".
- **Secrets in commits** are looked for by GitHub's secret scanning, a setting of the repository, on
  when checked on 2026-12-28.

## What is not built yet

- **Sign-in:** single sign-on, multi-factor sign-in, passwords, an expiry date on keys, changing a
  person's role, and removing a person.
- **A confirmation step** before the AI writes for an agent.
- **An audit log** of who read, approved, changed or deleted what. The traces say who made an AI
  call, and `filings` which ticket writes were made, not by whom.
- **Erasing or exporting one person's data on request.** It is done by hand, and the tables marked
  "no window" above keep growing.
- **A limit on signed-out use that a new browser cookie doesn't reset.**
- **Security headers,** such as a content security policy: `next.config.ts` sets none.
- **Dependency checks:** no automatic alert or update for a vulnerable package.
- **An outside penetration test or a certification,** such as SOC 2 or ISO 27001.

The requirements of [OWASP's Application Security Verification Standard](https://asvs.owasp.org/)
are a useful list to hold this note against. WorkBot hasn't been assessed against it.
