# WorkBot, the product

WorkBot is an enterprise workflow platform: it takes requests from a company's
employees and customers, answers questions from the company's own documents, and turns
documents, calls and recordings into filed requests for the right team. How it runs is in
[`docs/architecture.md`](../../docs/architecture.md).

Each company is a tenant: a file in `content/customers/`, with its own build
([D22](../architecture/decisions.md#d22)) and its own rows, kept apart by Postgres
([D24](../architecture/decisions.md#d24)). There are 2, both made up: Fieldstone Supply, the
default, and Harbor Dental. Setting one up is in [`docs/config.md`](../../docs/config.md).

## Surfaces and who uses each

| Surface                                                                                                                                         | Who                      | What it does                                                                                                                                                       |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/chat` ([`src/app/api/chat/route.ts`](../../src/app/api/chat/route.ts))                                                                        | customers, the public    | Answers from the `faq` and `policies` sections only, with memory per visitor cookie; a signed-in employee also gets the tools and memory of their role and account |
| `/requests`, `/requests/new`, `/requests/<id>`                                                                                                  | employees                | File, filter and follow requests; attach documents and recordings; run a research report                                                                           |
| `/voice`                                                                                                                                        | employees                | A spoken call that asks at most 2 questions and files a request                                                                                                    |
| `/policies`, `/dashboards`                                                                                                                      | employees                | Read the policies; see request and usage charts                                                                                                                    |
| `/admin` (inbox, requests, tickets, vendors, locations, prompts, traces, evals, assistant, users, settings)                                     | the team running WorkBot | Review doubtful documents, delete requests, version prompts, read traces and eval scores, see the ticket copy and its age, keep vendors and locations              |
| API: `/api/chat`, `/api/intake`, `/api/documents`, `/api/voice`, `/api/generate`, `/api/requests`, `/api/admin/vendors`, `/api/admin/locations` | other systems            | The same features as JSON; the ones that call a model are rate-limited                                                                                             |
| Terminal: `pnpm chat`, `explain`, `scrape`, `browse`, `video`, `extract`, `eval`, `rule`, `generate`, `users`                                   | engineers                | Run and measure the agents locally, propose a rule, generate an entity                                                                                             |

The chat is public, and gives an employee who signs in more tools. Everything else for employees needs a key and a role: viewer, agent or admin
([D25](../architecture/decisions.md#d25)).

The teams a request can go to are the customer's: `operations`, `support` and `finance` for
Fieldstone ([`content/customers/fieldstone-supply.json`](../../content/customers/fieldstone-supply.json)).

The customer's tickets are copied from GitHub issues, and rules clean each record before a model
reads it ([`docs/data-layer.md`](../../docs/data-layer.md)).

## What WorkBot does not do

- It doesn't issue refunds, place orders or change accounts: it files a request for a person.
  The one place it writes outside itself is the ticketing system, where an
  agent's or admin's chat can file a ticket or comment on one. It never closes, reassigns or deletes a ticket.
- The public chat doesn't read internal documents, save notes or search the web
  ([`toolsFor`](../../src/lib/tools.ts), [D26](../architecture/decisions.md#d26)).
- It doesn't transcribe the audio of recordings, only their frames.
- It doesn't send email: notifications wait in the outbox on `/admin/inbox`.
- It doesn't use any model provider but Anthropic ([D3](../architecture/decisions.md#d3)).
