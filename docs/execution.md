# How each operation runs

Every operation of WorkBot, by the kind of work it is. Before you add one, find its kind here. The
decision is D42 in [`brain/architecture/decisions.md`](../brain/architecture/decisions.md).

## The 4 kinds

| Kind         | How long           | Is someone waiting?        | When it fails halfway                        |
| ------------ | ------------------ | -------------------------- | -------------------------------------------- |
| **Request**  | a few seconds      | yes, for the answer        | the caller is told, and tries again          |
| **Stream**   | seconds to minutes | yes, and reads as it comes | what arrived stays, and the person retries   |
| **Job**      | seconds to minutes | no                         | the engine runs the failed step again        |
| **Workflow** | minutes to days    | no, it waits for people    | it goes on from the last step that completed |

To place an operation, ask how long it takes, whether someone is waiting, and what happens when it fails
halfway. A caller who needs the result of a job gets a 202 with an address to follow.

Requests and streams run in a Vercel function. Jobs and workflows are Inngest functions, and each of their
steps is a call to `/api/inngest`, so it runs in a Vercel function too. A function here stops after 300
seconds, or sooner where a page or a route sets its own limit (`maxDuration`).

## Every operation

Times marked "measured" are the median of one model call in the development database's traces, on Haiku,
read on 2026-12-31. They come from few calls. The rest are estimates, or the limit the code sets.

### Requests

| Operation                                                                                                                                                                                                                                                                                                                                            | Why it is a request                                                                                                 |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Pages, `/api/health`, `/api/requests` and the entities' `/api/admin/vendors` and `/api/admin/locations`                                                                                                                                                                                                                                              | Reads and single writes to Postgres                                                                                 |
| `/api/realtime`                                                                                                                                                                                                                                                                                                                                      | A one-time pass to the live calls: two statements                                                                   |
| Writes from the pages: `setStatus`, `removeRequest`, `addVendor`, `addLocation`, `saveSplit`, `addPromptVersion`, `forgetMemory`, `forgetAllMemories`, `forgetConversation`, `forgetAllConversations`, `signIn`, `signOut`, `addUser`, `addKey`, `endKey`, `disconnectGitHub`, `revokeConnection`, `makePhoneCode`, `makeSlackCode`, `unlinkChannel` | One or a few statements                                                                                             |
| `connectGitHub`                                                                                                                                                                                                                                                                                                                                      | One check of the token with GitHub, and the person waits to know if it works                                        |
| `/api/intake` and `submitRequest`                                                                                                                                                                                                                                                                                                                    | Filing a request, with 1 model call at most                                                                         |
| `/api/voice`                                                                                                                                                                                                                                                                                                                                         | One turn of a call, 1 or 2 model calls. The caller is listening                                                     |
| `POST /api/documents` and `/api/documents/[id]`                                                                                                                                                                                                                                                                                                      | The first checks the document, keeps it and answers 202. The second says how the reading goes                       |
| `uploadDocuments`, `review`, `runReminders`, `sendLetterBack`, `dispatchEvents`                                                                                                                                                                                                                                                                      | They write to the inbox or send an event, and a run does the work                                                   |
| `/api/webhooks/github`, `/api/webhooks/twilio`, `/api/webhooks/twilio/status`                                                                                                                                                                                                                                                                        | A signature check and a write. The sender expects an answer within seconds                                          |
| `/api/webhooks/slack`                                                                                                                                                                                                                                                                                                                                | It answers Slack at once, and the turn runs [after the response](#after-the-response)                               |
| `/api/inngest`                                                                                                                                                                                                                                                                                                                                       | How the engine calls each step                                                                                      |
| `uploadSheet`, `askSheet`                                                                                                                                                                                                                                                                                                                            | Reading a sheet makes no model call. A question stops at 45 seconds                                                 |
| `askAboutRecording`                                                                                                                                                                                                                                                                                                                                  | 1 model call, over notes already kept                                                                               |
| `syncNow`, `reconcileNow`                                                                                                                                                                                                                                                                                                                            | The person pressed a button and waits for the count. The jobs `sync` and `reconcile` do the same work on a schedule |
| `submitDocument`, `attachRecording`, `investigateRequest`                                                                                                                                                                                                                                                                                            | [In the wrong place](#in-the-wrong-place)                                                                           |

### Streams

| Operation               | Why it is a stream                                                                                               |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `/api/chat`             | The person reads the reply as it is written, over server-sent events. It has up to 60 seconds                    |
| `/api/chat/[id]/stream` | A page that lost a chat reply reads it again from its start, and follows it to its end. `DELETE` stops the reply |
| `/api/generate`         | A dashboard is drawn as its lines arrive. It has up to 60 seconds                                                |

A chat reply outlives its page ([how](architecture.md#three-flows)). Closing the page doesn't stop it: it is finished
and saved, within the same 60 seconds, and paid for. Stop does, by taking the reply's copy away, which its writer notices
within about a second.

### Connections that last

`pnpm realtime` is a WebSocket server of its own, for [live calls](#live-calls). It isn't a function: a call can
outlast one, and its listener has to stay up.

### Jobs

| Operation        | When                                           | Why it is a job                                                                                   |
| ---------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `channel-reply`  | a phone sends a message                        | Twilio's webhook can't wait for the model. Only a failed step runs again, so a send costs no turn |
| `reminders`      | daily at 09:00 UTC, or from the inbox          | Nobody waits. Each notice is a step, so a retry doesn't send it twice                             |
| `watch`          | hourly                                         | It reads the traces and alerts                                                                    |
| `sync`           | every 15 minutes                               | It copies the tickets that changed                                                                |
| `reconcile`      | daily at 03:00 UTC                             | It compares every ticket                                                                          |
| `retention`      | daily at 04:00 UTC                             | It deletes what has outlived its window, a step for each table                                    |
| `deliver-events` | after a request is filed, and every 15 minutes | Whoever filed it doesn't wait for the notice or the analytics                                     |

Reading a document is a job as well. One made-up invoice was filed 4.8 s after it was sent: 1.4 s to classify it
and 2.9 s to extract it, measured once on 2026-12-31. It runs as the first steps of the workflow below.

### Limits and failures

| Function                                                                 | Steps at once               | Tries after the first |
| ------------------------------------------------------------------------ | --------------------------- | --------------------- |
| `document-approval`                                                      | 2 for each sender, 5 in all | 3                     |
| `channel-reply`                                                          | 1 for each phone, 5 in all  | 3                     |
| `sync`, `reconcile`, `reminders`, `watch`, `retention`, `deliver-events` | 1 each                      | 3                     |

- **A sender is a user**, from the admin inbox or from the API, by the id of whose session or key it was.
- **What a limit counts** is steps running, not runs. A document waiting for a reviewer holds no place.
- **One layer tries again.** In a document's and a phone's run, a failed model call goes back to Inngest, which
  waits longer each time. The AI SDK's own 2 retries are off there. A record that doesn't fit its schema is
  still asked for up to 3 times in one step, because the model is told what was wrong.
- **An error the provider marks as final** (`failFast`), such as a malformed PDF, ends the run at once.
- **A run that gives up leaves a dead letter** at `/admin/jobs`, for 30 days. An admin can send it back once. If
  it fails again it leaves a new letter. The hourly watch tells the alert team how many arrived.
- **A queue that falls behind raises an alert.** The hourly watch tells the alert team how many documents have
  waited over 30 minutes to be read. The watch runs on Inngest too, so it can't say that Inngest itself stopped.
- **Inngest's plan has a limit of its own** for the whole account: 5 steps at once on the free plan and 100 on
  Pro ([pricing](https://www.inngest.com/pricing), read on 2026-12-31), shared by every function. It is also the
  [highest limit a function may ask for](https://www.inngest.com/docs/functions/concurrency), so ours ask for 5 in
  all. Raise them with the plan.

### The load test

`pnpm load` floods the document queue: one noisy sender queues 300 PDFs, 100 of them broken, and then 4 others
queue 50 each. It builds the app and runs it with an Inngest dev server and a database of its own, and fails when a
document is lost, unfinished or in the wrong place. Run once with Haiku on 2026-12-31, on an Apple M3:

| Sender | Sent | Stored | For review | Failed | Dead letters | p50 s | p95 s | Last s |
| ------ | ---- | ------ | ---------- | ------ | ------------ | ----- | ----- | ------ |
| noisy  | 300  | 200    | 0          | 100    | 100          | 154.0 | 286.3 | 295.6  |
| a      | 50   | 50     | 0          | 0      | 0            | 34.2  | 64.4  | 66.7   |
| b      | 50   | 50     | 0          | 0      | 0            | 35.2  | 65.4  | 68.4   |
| c      | 50   | 50     | 0          | 0      | 0            | 33.9  | 67.4  | 69.9   |
| d      | 50   | 50     | 0          | 0      | 0            | 34.2  | 64.8  | 67.7   |

All 500 were queued in 0.13 s. The 900 model calls cost $0.1962, and no rate limit refused one. The times run
from a document's arrival to its last change of status, so they include the wait. A percentile is the nearest rank.

These runs had 10 places in all. With the 5 of today, one free run gave the 4 others their last document after 20 to
40 s instead of 15 s, and everything after 63 s instead of 62 s.

**What it shows:** the others finished within 70 s, while the noisy sender's backlog took 296 s. The dead letters are
exactly the broken PDFs, each after one call, and nothing was lost.

**The limit of 2 for each sender stays.** We compared it with 5 on the free stand-in, one run each. The stand-in is
faster than Haiku, so compare these times only with each other:

| Limit for each sender | The others' p50 | The others' last | Everything |
| --------------------- | --------------- | ---------------- | ---------- |
| 2                     | 8 s             | 15 s             | 62 s       |
| 5                     | 11 to 13 s      | 24 s             | 29 s       |

With 5 the batch ends in half the time, and everybody else waits about half as long again. People who send a few
documents matter more than a bulk run. The price is that 8 of the 10 places stay empty once the others are done.

**What it doesn't show:**

- Fairness in general. It is one mix of senders, and Inngest orders the work under one key on a best-effort basis.
- Inngest Cloud, where the plan's own limit applies. This was its dev server.
- `POST /api/documents`. The documents go in through the functions it calls, because 500 posts would meet each
  caller's hourly limit.
- Real documents. These are one-page typed invoices, so none needed a reviewer.

### Workflows

| Operation           | When               | Why it is a workflow                                                                               |
| ------------------- | ------------------ | -------------------------------------------------------------------------------------------------- |
| `document-approval` | a document arrives | It may wait 3 days for a reviewer, and has to survive a deploy meanwhile, without reading it again |

### After the response

Work that Next runs once the answer has gone out (`after`). It looks like a job, but **nothing retries it**:
when the server stops or the work fails, it is lost.

| Operation                                                      | What is lost when it fails                                        |
| -------------------------------------------------------------- | ----------------------------------------------------------------- |
| A Slack turn                                                   | the reply. The person has to ask again                            |
| Saving a web chat turn, and the facts it told about the person | the facts. The browser sends the turn again with the next message |
| Analytics events, and the cache's measurements                 | one count                                                         |

### In the terminal

The `pnpm` commands run until they finish, with the person watching. None is part of the deployed app.

## Events

`fileRequest` (`src/lib/events.ts`) writes a request and its `request.created` event in one SQL statement, so there
is never one without the other, however the request was filed. 2 consumers read the events, each in order and from
a position of its own in `event_offsets`: **notifications** tells the team in the outbox, and **analytics** sends
`request_submitted` to PostHog.

- **When:** right after the response that filed the request, and every 15 minutes for what that missed, or with
  **Dispatch now** at `/admin/jobs`. The course checks every minute. That is 43,200 runs a month, each counted
  again for every step, where Inngest's free plan includes
  [50,000 executions](https://www.inngest.com/pricing), and it would keep a
  [Neon database](https://neon.com/docs/introduction/scale-to-zero) from sleeping after its 5 idle minutes. Both
  were read on 2026-12-31. Ours is 2,880 runs a month, at the ticket sync's own minutes, and one for each request.
- **Twice is harmless.** A unique key on `notifications` holds one notice for each event. Analytics can count one
  twice, if the server stops between the call and the move of its position.
- **An event that fails 3 times**, 10 seconds apart, becomes a dead letter and the ones after it go on. Sending the
  letter back runs that consumer alone. A version with no reader fails this way.
- **A service that is out isn't a failure.** When PostHog can't be reached, or answers anything but a 400 or a 413,
  its events wait, and "Behind" at `/admin/jobs` grows. After 30 minutes the hourly watch tells the alert team, once an hour until they are read.
- **A request deleted before its event is read** is skipped by both.
- **Versions:** an event's shape is an API. A reader ignores fields it doesn't know. A change that would break one
  is a new version, with a reader of its own beside the old one.

**Never read events by id alone.** Ids are given out before a commit, so event 2 can appear before event 1. Each event
keeps the transaction that wrote it, and a consumer reads only those older than every transaction still running
(`pg_snapshot_xmin`). `src/lib/events.postgres.test.ts` holds one open and shows it, on the Postgres of this
machine; it skips where there is none, as in CI. Two things follow:

- A transaction left open anywhere on the server holds every event back until it ends.
- After a dump is restored on **another server**, its transaction numbers start again, and new events would look
  already read. Before the app starts there, run `update events set tx = '0'; update event_offsets set tx = '0';`
  as the owner. Restore a dump taken when neither consumer was behind.

## Following a document

`POST /api/documents` answers 202 with the document's `id` and `url`, and the same address in the
`Location` header. `GET` that address until the status is final:

| Status            | Final | Meaning                                                            |
| ----------------- | ----- | ------------------------------------------------------------------ |
| `received`        | no    | kept, and waiting to be read                                       |
| `extracted`       | no    | read, and about to be filed                                        |
| `awaiting_review` | no    | a person has to check the fields in `review`, at `/admin/inbox`    |
| `stored`          | yes   | filed. `request` and `document` hold the request and what was read |
| `rejected`        | yes   | a reviewer refused it, so nothing was filed                        |
| `expired`         | yes   | nobody reviewed it within 3 days, so nothing was filed             |
| `failed`          | yes   | it couldn't be read, and `error` says why                          |

- While it isn't final, `Retry-After` says how many seconds to wait: 2, or 60 while a person decides.
- The 202 came in 12 to 94 ms, for a small file and for one of 9.5 MB, on a built app and a database on the same
  machine. Vercel refuses a body over 4.5 MB, so a larger file doesn't reach the app there.
- Sending the same document twice files it twice. Nothing tells them apart yet.
- A web page is read once, when the run starts, and its text is kept. The address is checked both when it
  is sent and when it is read.

## Live calls

Staff follow the voice calls at `/admin/calls`, and an agent can write to the caller. No audio goes through this,
only text.

1. The voice page makes up an id for its call and sends it with each turn to `/api/voice`. That stays a request.
2. The app publishes the caller's words and WorkBot's answer with Postgres's `NOTIFY` (`src/lib/calls.ts`). The page
   doesn't: it could make up a line that WorkBot never said.
3. Every `pnpm realtime` process listens on the customer's channel and gives each frame to its own sockets
   (`src/lib/realtime.ts`). So a caller on one and a supervisor on another hear each other.
4. An agent's note goes to that server, which publishes it the same way. The caller reads it on the page. It isn't
   spoken, and the model doesn't see it.

`NOTIFY` keeps nothing. Someone who opens the page late sees what is said from then on, and a server that lost its
listener misses what was sent meanwhile. If that ever matters, store the frames and publish their ids.

**Try it here:** `pnpm dev`, and `pnpm realtime` beside it. It needs a `postgres://` `DATABASE_URL`: the embedded
database opens in one process. A second one, `pnpm realtime --port 3302`, shows 2 instances at work.

## What runs where

| Part                               | Where                                   | Why                                                                          |
| ---------------------------------- | --------------------------------------- | ---------------------------------------------------------------------------- |
| Pages, routes, Server Actions      | Vercel functions                        | Each ends within its limit, and nothing is lost when an instance goes        |
| Jobs and workflows                 | Inngest calls `/api/inngest`, on Vercel | Inngest waits and retries; each step is one short call                       |
| Live calls (`pnpm realtime`)       | A process that stays up, in a container | A call outlasts a function, and `LISTEN` needs one connection for good       |
| Data, and the channel between them | Postgres, on Neon                       | One database holds the state, so any number of functions and servers can run |

**The realtime server has no host yet,** so the deployed site has no live calls: `/admin/calls` says so, and the voice
line works without it. Any host that keeps a Node process up will do. It needs:

- `pnpm realtime --host 0.0.0.0 --port <port>`, behind the host's TLS.
- The app's `CUSTOMER`, and `REALTIME_ORIGINS` with the app's address.
- `DATABASE_URL`, and `REALTIME_DATABASE_URL` with Neon's direct address. `LISTEN`
  [doesn't work through its pooler](https://neon.com/docs/connect/connection-pooling). A database that scales to
  zero ends the listener too; it reconnects, and misses what was said meanwhile.
- `REALTIME_URL` in the app's own settings, as `wss://`.

This is not proven on Neon: every check so far ran on a local Postgres.

### The limits of a function

Read from Vercel's pages on 2026-12-31 ([limits](https://vercel.com/docs/functions/limitations),
[WebSockets](https://vercel.com/docs/functions/websockets)):

| Limit        | Vercel                                                                | What it means here                                                                                                                                                                                      |
| ------------ | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Time         | 300 s by default, and at most on Hobby. 800 s on Pro, 1,800 s in beta | An investigation can run past it, with no progress shown: it should be a job                                                                                                                            |
| Request body | 4.5 MB. 20 MiB in public beta                                         | Documents take up to 10 MB and recordings up to 50 MB, so a larger file works on your machine and is refused there before our code runs. They must go to storage directly. Sheets stop at 4 MB for this |
| Connections  | A WebSocket closes at the function's time limit                       | Live calls run in a process of their own                                                                                                                                                                |
| Memory       | An instance keeps nothing for the next                                | Rate limits, reply copies and events are in Postgres                                                                                                                                                    |

## In the wrong place

- **Investigating a request is the next to move** (`investigateRequest`). It runs for up to 300 seconds inside a
  Server Action, and the page's limit is the same 300, so Vercel can stop it before it saves its report. The
  person sees no progress, and a failure loses all the work and its cost. It should be a job with its state on
  the request.
- **Attaching a recording** (`attachRecording`). It is an upload of up to 50 MB, then a model call for each group
  of frames, inside a Server Action. It has the same problems.
- **"File it from a document" on the new-request page** (`submitDocument`). It reads the document inside a Server
  Action, 2 model calls or more (2.7 s each, measured over 8), and files it at once with its doubtful fields
  marked. It stays because the person is waiting to land on the request.
- **Large uploads.** Documents over 4.5 MB and most recordings need to go straight to storage
  ([the limits](#the-limits-of-a-function)).
- **A Slack turn** runs after the response instead of in a job, so a restart loses it (D39).
