# WorkBot, the product

WorkBot is an enterprise workflow platform: it takes requests from Fieldstone Supply's
employees and customers, answers questions from the company's own documents, and turns
documents, calls and recordings into filed requests for the right team. How it runs is in
[`docs/architecture.md`](../../docs/architecture.md).

## Surfaces and who uses each

| Surface                                                                                           | Who                      | What it does                                                                             |
| ------------------------------------------------------------------------------------------------- | ------------------------ | ---------------------------------------------------------------------------------------- |
| `/chat` ([`src/app/api/chat/route.ts`](../../src/app/api/chat/route.ts))                          | customers, the public    | Answers from the `faq` and `policies` sections only, with memory per visitor cookie      |
| `/requests`, `/requests/new`, `/requests/<id>`                                                    | employees                | File, filter and follow requests; attach documents and recordings; run a research report |
| `/voice`                                                                                          | employees                | A spoken call that asks at most 2 questions and files a request                          |
| `/policies`, `/dashboards`                                                                        | employees                | Read the policies; see request and usage charts                                          |
| `/admin` (inbox, requests, prompts, traces, assistant, settings)                                  | the team running WorkBot | Review doubtful documents, delete requests, version prompts, read traces                 |
| API: `/api/chat`, `/api/intake`, `/api/documents`, `/api/voice`, `/api/generate`, `/api/requests` | other systems            | The same features as JSON, rate-limited                                                  |
| Terminal: `pnpm chat`, `explain`, `scrape`, `browse`, `video`, `extract`, `eval`                  | engineers                | Run and measure the agents locally                                                       |

The teams a request can go to are `operations`, `support` and `finance`
([`src/lib/request-model.ts`](../../src/lib/request-model.ts)).

## What WorkBot does not do

- It doesn't act on anything outside itself: no refunds, orders or account changes. It files
  a request for a person.
- The public chat doesn't read internal documents, save notes or search the web
  ([`customerTools`](../../src/lib/tools.ts)).
- It doesn't sign anyone in: the admin area is open to whoever reaches it (a known gap).
- It doesn't transcribe the audio of recordings, only their frames.
- It doesn't send email: notifications wait in the outbox on `/admin/inbox`.
- It doesn't use any model provider but Anthropic ([D3](../architecture/decisions.md#d3)).
