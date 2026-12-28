# The data layer

How WorkBot holds the customer's records, keeps them fresh, cleans them and caches what it
doesn't copy. Each number below names the run it came from. This page is for the next person
who changes an integration. [`integrations.md`](integrations.md) covers how each system is
reached and why. The decision is D21 in
[`brain/architecture/decisions.md`](../brain/architecture/decisions.md).

## Key points

- **One shape per concept.** A ticket or a contact looks the same whatever its source, so
  the tools and the rules are written once.
- **A copy in Postgres** answers the assistant. GitHub is read by 3 paths that each log how
  far behind they left the copy: a pull every 15 minutes, a webhook, and a nightly full read.
- **Rules run before the model.** 10 rules (3 in `content/rules.rules`, 7 in
  `content/customers/fieldstone-supply.rules`) normalize phones, derive
  companies, route tickets and flag large invoices. Every change they make is recorded on the
  row.
- **What isn't copied is cached**, and its age is stated. A web page is kept for an hour, and
  the answer says "As of 16:18 UTC".
- **4 things are not built** (see the last section): deals and a second provider, real
  webhook deliveries, an alert on a stale copy, and cache ages per field.

## The shape

`src/lib/unified.ts` maps every source into 2 types. The provider's record stays whole in
`raw`, so a field only one provider has stays there until a second provider needs it.

| Concept | Fields                                                                                       | Sources today                                                     | Id                                                        |
| ------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | --------------------------------------------------------- |
| Ticket  | `source`, `key`, `title`, `body`, `state`, `assignee`, `labels`, `team`, `link`, `updatedAt` | GitHub issues (`fromIssue`), WorkBot requests (`fromRequest`)     | `source#key`, such as `github#owner/repo#164`             |
| Contact | `source`, `key`, `name`, `email`, `phone`, `company`                                         | logins on issues (`fromLogin`), document senders (`fromDocument`) | `source#key`; a sender is keyed by its email, lower-cased |

- **Upserts:** a ticket's version older than the row's is dropped, so a late delivery loses to
  a newer pull. A contact's upsert fills only what the row lacks.
- **Kept for 30 days:** the rows of `sync_log` and `cache_reads`
  ([Retention](config.md#retention)).
- **Tables:** `tickets`, `contacts`, `syncs` (each pull), `sync_log` (each lag), `cache` and
  `cache_reads`, all in `src/lib/schema.ts`.

## The paths and their measurements

| Path      | When                                           | What it does                                                                      | Measured                                                                                                                                                   |
| --------- | ---------------------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pull      | Every 15 minutes, and on **Sync now**          | Reads what changed since the copy's newest change, 100 issues a page              | **Median lag 72 s**, 2 changes logged, dev database, 2026-12-23 (read from `sync_log` while writing this page)                                             |
| Webhook   | On each `issues` event from GitHub             | Checks the signature, replaces the row or drops it on `deleted`                   | **200 stored** for a locally signed copy of sandbox issue #1 (PR #282, 2026-12-23). The 21 h it logged is that issue's age, not the path's lag             |
| Reconcile | Nightly at 03:00 UTC, and on **Reconcile now** | Reads every issue, open then closed; logs `missed` and `gone` rows and fixes them | **7 issues read, 0 missed, 0 gone** (PR #282, 2026-12-23). A later run read 6 and dropped the 1 GitHub no longer listed (`gone`, dev database, 2026-12-23) |

- **First call to GitHub:** connecting takes 0.95 s, listing the tools 0.34 s, and a page of
  5 issues 1.17 s (`pnpm github:probe`, 2026-12-22, in
  [`integrations.md`](integrations.md)).
- **The copy, as this page was written:** 25 tickets (7 from GitHub, 18 from WorkBot
  requests) and 3 contacts, in the dev database on 2026-12-23.
- **What the backfill doesn't log:** the first pull logs no lags, since its lag would be the
  age of old issues.

`/admin/tickets` shows the size, the median lags, what reconciliation found and the page
cache.

## The rules

The product's 3 rules, which name no team, are in `content/rules.rules`; the customer's
routing rules are beside its file, in `content/customers/<id>.rules`, read after the
product's. Both are checked at load: a duplicate id, a product rule that sets a team, or a
team that isn't in the customer's file stops the app. `applyRules` in `src/lib/rules.ts` runs the rules in
order, and each rule sees the record as the rules before it left it. Every change leaves
`{rule, field, from, to}` in the row's `applied`. A rule that changes nothing writes nothing.

| Rule                       | On      | When                                                           | Does                               |
| -------------------------- | ------- | -------------------------------------------------------------- | ---------------------------------- |
| `phone-e164`               | contact | the phone has 7 or more digits                                 | normalizes it to E.164             |
| `company-from-email`       | contact | no company, and the email has a domain                         | names the company after the domain |
| `label-finance`            | ticket  | no team, and a label `finance`                                 | team: finance                      |
| `label-support`            | ticket  | no team, and a label `support`                                 | team: support                      |
| `label-operations`         | ticket  | no team, and a label `operations`                              | team: operations                   |
| `route-finance`            | ticket  | no team, and the title says invoice, refund, payment, billing… | team: finance                      |
| `route-support`            | ticket  | no team, and the title says customer, return, order, password… | team: support                      |
| `route-operations`         | ticket  | no team, and the title says delivery, warehouse, dock, laptop… | team: operations                   |
| `finance-duplicate-charge` | ticket  | the title says duplicate charge, charged twice, paid twice     | team: finance                      |
| `invoice-over-5000`        | invoice | USD and a total over 5,000                                     | flags the total for a person       |

**Measured** (PR #283, 2026-12-23):

- **Reconcile now** read 6 sandbox issues, and each got its team and the rule that set it.
- A phone typed as `510.555.0142` found the contact stored as `+15105550142` in one terminal
  chat on Haiku: 2 calls, $0.0023.
- In a later chat by the user, ticket #3 was routed to finance by `label-finance`.

## The cache

`cached` in `src/lib/cache.ts` keeps reads of sources WorkBot doesn't copy. Only `read_url`
uses it today: a page is kept for an hour, per caller, and the answer starts `As of 14:02 UTC:`.

- **Outcomes:** each read is a `hit`, `stale` (served at once and replaced behind the read) or
  a `miss`. Each read is logged in `cache_reads` with the age it served.
- **Measured** (PR #284, 2026-12-23): reading example.com twice in one chat on Haiku gave a
  miss at 0 s and then a hit at 2 s, with both answers saying 16:18 UTC. 2 calls, $0.0018.
- **The dev database, 2026-12-23:** 4 reads, 2 of them hits.
- **Invalidation:** the ticket copy is not cached. Its rows are replaced by a webhook or a
  pull, so it follows GitHub's own events. A ticket WorkBot files reaches the copy the same
  way.

## Built

- The unified shape for tickets and contacts, from 2 sources each.
- The pull, the reconciliation and the webhook route, each logging its lag, and the 4 cards on
  `/admin/tickets`.
- The 10 rules, checked at load, with their trail on every row.
- The page cache with a stated age, per caller, with its hit rate on the card.

## Not built

- **Deals and a second external provider.** The shape has room for them, but there is no CRM
  and no account for one, so tickets come from GitHub only.
- **Real webhook deliveries.** GitHub needs a public address to send events. The route was
  tested with a locally signed delivery only, so the copy relies on the 15-minute pull.
- **An alert on a stale copy.** The card shows the lag, but nothing warns anyone when the copy
  stops updating, such as after a token expires.
- **Cache ages per field.** The age is set per source (a page lasts an hour). A CRM would want
  an age per field: an email changes rarely, while a deal's stage can change every hour.
