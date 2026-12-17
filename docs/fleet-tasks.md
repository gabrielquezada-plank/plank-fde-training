# Fleet tasks

Fifty tasks for the Day 22 agent fleet: each one fits an agent's single session, changes files that no other task changes, and names the test to write first. Each section has the same 5 fields as the Task issue form (`.github/ISSUE_TEMPLATE/task.yml`). The first line of its **Constraints** lists every file it changes, and `scripts/fleet.test.ts` fails if 2 tasks share one.

**Where they came from:**

- **F-01 to F-04:** earlier reviews and the gaps listed in `docs/architecture.md`.
- **F-05 to F-20:** a survey of the libraries, routes and workflows.
- **F-21 to F-35:** a survey of the CLIs, the eval sets, the public site and the README.
- **F-36 to F-50:** a survey of the pages and components.

The 3 surveys proposed 75 candidates, and these are the 50 kept.

File them as GitHub issues labeled `fleet` with `node scripts/fleet.mjs file docs/fleet-tasks.md`. Add `--dry-run` first to see what it would file. A rerun skips the tasks already filed.

## F-01 Rate limit: name the 5-minute limit in its 429

**Goal**

The chat's 5-minute burst limit answers with `TOO_MANY_REQUESTS`, which says "You have reached this hour's limit" (`src/lib/rate-limit.ts:54-55`), so a caller refused by the 5-minute window is told the wrong window. Each limit's 429 should name its own window.

**Acceptance criteria**

- [ ] An hourly refusal answers 429 with `{ error: "Too many requests. You have reached this hour's limit; try again later." }`, the current `TOO_MANY_REQUESTS`, unchanged
- [ ] A `CHAT_BURST` refusal answers 429 with `{ error: "Too many requests. You have reached the limit of 20 messages per 5 minutes; try again in a few minutes." }`, with no "hour" in it
- [ ] Both keep a `Retry-After` header that is a positive whole number

**Constraints**

- Changes only `src/lib/rate-limit.ts` and `src/lib/rate-limit.test.ts`.
- No new dependency. `Limit` gains an optional `message` string, and `CHAT_BURST` sets the text above. `TOO_MANY_REQUESTS` keeps its text, since `src/lib/request-actions.ts` and `src/lib/inbox-actions.ts` use it. The limits (20 per hour, 20 per 5 minutes) and the routes don't change.

**Related code and docs**

- `src/lib/rate-limit.ts`: `TOO_MANY_REQUESTS`, `CHAT_BURST` and `rateLimited`
- `src/app/api/chat/route.ts:112`: the hourly check, then the burst check
- `docs/architecture.md`: lists this as a known gap

**Test**

`src/lib/rate-limit.test.ts`, with PGlite as the existing tests use. Spend the hourly limit as the existing test does (`vi.resetModules()` and `vi.stubEnv("RATE_LIMIT_PER_HOUR", "1")`, since the Vitest config sets it to 10000), and spend `CHAT_BURST` the same way; `toEqual` each 429's body to its string above, and expect `Number(response.headers.get("Retry-After"))` to be a positive integer in both.

## F-02 Env: say who the spend alert goes to

**Goal**

`src/lib/env.ts:160` and `.env.example:71` say the hourly watch "alerts ops", but the watch files its alert for the `operations` team. Say so, and check that every variable `env.ts` reads is documented in `.env.example`.

**Acceptance criteria**

- [ ] `ALERT_DAILY_DOLLARS`'s comment in `src/lib/env.ts` and in `.env.example` says it "alerts the operations team", and neither file matches `/\bops\b/`
- [ ] A test fails when `src/lib/env.ts` reads a variable that `.env.example` doesn't list

**Constraints**

- Changes only `src/lib/env.ts`, `.env.example` and `src/lib/env-example.test.ts`.
- No new dependency. No variable is added, removed or renamed, and no value or default changes.

**Related code and docs**

- `src/inngest/watch.ts`: where the alert goes
- `src/lib/env.ts`: every `readOptional("…")` and required read

**Test**

`src/lib/env-example.test.ts` reads both files as text. Collect every name matched by `/readOptional\("([A-Z_]+)"\)|process\.env\.([A-Z_]+)/g` in `env.ts`, plus the required reads, and expect each to appear as `NAME=` at the start of a line in `.env.example`; expect both files to contain "alerts the operations team" and neither to match `/\bops\b/`.

## F-03 Config test: keep .env.example readable in all 3 CLIs

**Goal**

Day 21's review found that OpenCode's rules could lock out `.env.example`, the secret-free template agents need to read. `scripts/agent-config.test.ts` checks that `.env` and `.env.local` are denied but never that `.env.example` stays allowed, so the same mistake could come back.

**Acceptance criteria**

- [ ] The test fails if Claude Code's deny list matches `.env.example`
- [ ] The test fails if any OpenCode `read` rule pattern matching `.env.example` is `deny`
- [ ] The test fails if Codex's profile denies `.env.example`

**Constraints**

- Changes only `scripts/agent-config.test.ts`.
- No new dependency. No config file changes: they're already right.

**Related code and docs**

- `.claude/settings.json`, `.codex/config.toml`, `opencode.jsonc`: the 3 rule sets
- `docs/agentic-development.md`: how each CLI is checked

**Test**

In `scripts/agent-config.test.ts`, a new `it` using `matchesGlob` from `node:path`: (a) for every entry of Claude's `permissions.deny` that starts with `Read(`, take the glob inside the parentheses without a leading `./`, and expect `matchesGlob(".env.example", glob)` to be false; (b) parse `.codex/config.toml` with `smol-toml`, and for every key of `permissions.workbot.filesystem[":workspace_roots"]` whose value is `"deny"`, expect `matchesGlob(".env.example", key)` to be false; (c) the same for every `"deny"` key of `openCode.permission.read`. Also expect `.env.example` to exist. Then break one config locally to see the test fail, and restore it.

## F-04 Chat: fall back to the small model when the main one fails

**Goal**

`chatModel` (`src/lib/chat.ts:17-21`) has no fallback: when the main model's call fails, the answer fails (`docs/architecture.md`, "Reliability as missing"). When a call to the main model throws before any output, retry it once on the small model.

**Acceptance criteria**

- [ ] When the main model's `doGenerate` throws, the call is answered by the small model
- [ ] When the main model's `doStream` throws before it returns a stream, the stream comes from the small model
- [ ] When the id is `"small"`, or equals the small model's id, there is no fallback: a rejecting `doGenerate` rejects with its own error and is called once
- [ ] A successful main call never calls the small model

**Constraints**

- Changes only `src/lib/chat.ts` and `src/lib/chat.test.ts`.
- No new dependency. Tracing (`traced`) still wraps every call, and `toChatTools` doesn't change. Only an error thrown by `doGenerate`, or by `doStream` before it returns, is retried; an `error` part inside a stream is not.

**Related code and docs**

- `src/lib/chat.ts`: `chatModel`
- `src/lib/tracing.ts`: how a model is wrapped
- `docs/architecture.md`: the proposed "model fallback chain"

**Test**

`src/lib/chat.test.ts`: mock `@ai-sdk/anthropic` with `vi.mock("@ai-sdk/anthropic", () => ({ createAnthropic: () => (id: string) => models[id] }))`, where `models` is a `vi.hoisted` map from model id to a `MockLanguageModelV4` from `ai/test` (as `src/app/api/chat/route.context.test.ts` uses it). Call `chatModel("claude-sonnet-5-5")` for the main model; the small one is `anthropic().models[0].id`. A main `doGenerate` that rejects with a small one returning "ok" makes `generateText` return "ok"; the same for `doStream`; `chatModel("small")` with a rejecting model rejects and calls it once; a main that succeeds leaves the small model's `doGenerate.mock.calls` empty.

## F-05 Requests: answer invalid input with the shared BadRequest shape

**Goal**

POST /api/requests returns Zod's raw issues (`src/app/api/requests/route.ts:35`), while the other routes map each issue to `{ code, path, message }` and declare a `BadRequest` schema. `src/app/api/requests/types.ts` has none, so this route's 400 body is covered by no contract.

**Acceptance criteria**

- [ ] `src/app/api/requests/types.ts` exports a `BadRequest` schema and type, the shape the intake and voice routes use
- [ ] A 400 from invalid input maps each issue to `code`, `path` (symbols made strings) and `message` only
- [ ] Both 400 bodies, invalid input and not-JSON, parse with `BadRequest`, and every issue has exactly the keys `code`, `message` and `path`

**Constraints**

- Changes only `src/app/api/requests/route.ts`, `src/app/api/requests/types.ts` and `src/app/api/requests/route.test.ts`.
- No new dependency. The 201 and GET responses don't change.

**Related code and docs**

- `src/app/api/intake/route.ts`: the mapping to copy (lines 32-41)
- `src/app/api/AGENTS.md`: every response body is parsed through its schema
- `src/lib/submit-request.test.ts`: calls this route through `viaApi`, so it must still pass

**Test**

`src/app/api/requests/route.test.ts`: with a blank title and an unknown team, `BadRequest.parse(body)` succeeds and `issues.map(i => i.path[0])` contains `"title"` and `"team"`; for that body and for the not-JSON body `"{not json"`, `for (const i of body.issues) expect(Object.keys(i).sort()).toEqual(["code", "message", "path"])`.

## F-06 Intake: log the triage failure and test the length checks

**Goal**

The intake route's catch drops the error unlogged (`src/app/api/intake/route.ts:52`), unlike `src/app/api/documents/route.ts:111`, so an intake 502 leaves no trace in the server log. Its tests check the status and path of the length 400s (`route.test.ts:87-99`) but never the message text in `types.ts:14-21`.

**Acceptance criteria**

- [ ] A failed triage calls `console.error` with a `POST /api/intake:` prefix and the error, and the response stays 502 with the same `TriageFailed` body
- [ ] The under-10 case's first issue has the message `A message needs at least 10 characters.`
- [ ] The over-limit case's first issue has the message `A message can be at most 10,000 characters.`

**Constraints**

- Changes only `src/app/api/intake/route.ts` and `src/app/api/intake/route.test.ts`.
- No new dependency. The 502 body text doesn't change.

**Related code and docs**

- `src/app/api/intake/types.ts`: the limits and their messages
- `src/app/api/documents/route.ts`: the logging pattern (line 111)

**Test**

`src/app/api/intake/route.test.ts`: with `vi.spyOn(console, "error")`, the invalid-triage case expects `toHaveBeenCalledWith("POST /api/intake:", expect.any(Error))`; extend the existing `it.each` rows (line 87) with each expected message and assert `issues[0].message`.

## F-07 Documents: refuse a file whose bytes don't match its type

**Goal**

POST /api/documents checks only the type the browser claims (`src/app/api/documents/route.ts:50`) before sending the bytes to the model. `src/lib/inbox-actions.ts:88-93` already refuses mislabeled files with `looksLike` (`src/lib/extract.ts:43`); this route doesn't, so a renamed file costs a model call.

**Acceptance criteria**

- [ ] A file whose first bytes don't match its type answers 400 with one issue at `["document"]` whose message is `<file name> isn't the file its name says it is.`, the inbox's wording
- [ ] The check runs before the rate-limit hit and before any model call
- [ ] A real PNG, PDF, JPEG or WebP header still files the document (201)

**Constraints**

- Changes only `src/app/api/documents/route.ts` and `src/app/api/documents/route.test.ts`.
- No new dependency. The test's `postFile` helper must send real signature bytes, since it sends 16 zero bytes today.

**Related code and docs**

- `src/lib/extract.ts`: `looksLike` (lines 43-58)
- `src/lib/inbox-actions.ts`: the same check on the inbox upload (lines 88-93)

**Test**

`src/app/api/documents/route.test.ts`: 16 zero bytes posted as `scan.png`, `image/png`, give 400, `issues[0].path` equal to `["document"]`, `issues[0].message` equal to `scan.png isn't the file its name says it is.`, and a model with no recorded calls; the PNG signature followed by padding gives 201.

## F-08 Generate: answer 502 when the company numbers can't be read

**Goal**

`requestSummary()` runs outside any try (`src/app/api/generate/route.ts:46-49`), so a database failure escapes as an unhandled 500 with no body, while the intake, voice and documents routes answer a typed 502.

**Acceptance criteria**

- [ ] When `requestSummary` rejects, POST /api/generate answers 502 with `{ error: "WorkBot couldn't read the company numbers. Try again." }`, and the body parses with a new `GenerateFailed` schema in `types.ts`
- [ ] The error is logged with `console.error`, and the model is never called
- [ ] The existing streaming, 400 and 429 tests still pass

**Constraints**

- Changes only `src/app/api/generate/route.ts`, `src/app/api/generate/types.ts` and `src/app/api/generate/route.test.ts`.
- No new dependency.

**Related code and docs**

- `src/lib/requests.ts`: `requestSummary` (line 181)
- `src/app/api/intake/types.ts`: `TriageFailed`, the pattern for the new schema

**Test**

`src/app/api/generate/route.test.ts`: mock `@/lib/requests` with `vi.mock("@/lib/requests", async (orig) => ({ ...(await orig()), requestSummary: vi.fn() }))`, since the file also imports `createRequest` from it, and make `requestSummary` reject; expect status 502, `(await res.json()).error` to be `WorkBot couldn't read the company numbers. Try again.`, and the mock model's `doStream` to have no calls.

## F-09 Chat: answer even when the visitor's memories can't be read

**Goal**

The chat route reads memories unguarded (`src/app/api/chat/route.ts:122`), so a database error there fails the whole chat, though the route's own rule is that "Memory must never break the chat" (line 191) and a failed summary already falls back (lines 133-137).

**Acceptance criteria**

- [ ] When `listMemories` rejects, the chat still streams a reply, with no memory note in the instructions
- [ ] The failure is logged with `console.error`
- [ ] The existing memory tests still pass

**Constraints**

- Changes only `src/app/api/chat/route.ts` and `src/app/api/chat/route.memory.test.ts`.
- No new dependency.

**Related code and docs**

- `src/lib/memory.ts`: `listMemories`
- `src/app/api/chat/route.memory.test.ts:155`: "still answers when extraction fails", the pattern to follow

**Test**

`src/app/api/chat/route.memory.test.ts`: with `vi.spyOn(memory, "listMemories").mockRejectedValue(new Error("db down"))`, expect status 200 and the reply text in the stream, the model's system messages not to contain "What you remember", and `console.error` to have been called.

## F-10 Request actions: refuse a mislabeled document before the model

**Goal**

`submitDocument` checks only `file.type` (`src/lib/request-actions.ts:346`) before sending the bytes to `ingest`. `uploadDocuments` refuses mislabeled files with `looksLike` (`src/lib/inbox-actions.ts:88-93`), but the new-request page's "File it from a document" doesn't.

**Acceptance criteria**

- [ ] A file whose bytes don't match its media type returns exactly `{ error: "<file name> isn't the file its name says it is." }`, and `ingest` is never called
- [ ] No request is created, and nothing counts against the rate limit for it
- [ ] `submitDocument` has at least one test; the file has none today

**Constraints**

- Changes only `src/lib/request-actions.ts` and `src/lib/request-actions.test.ts`.
- No new dependency. The new check runs after the existing size and type checks and before `allowed()`, so the bytes are read earlier than today.

**Related code and docs**

- `src/lib/extract.ts`: `looksLike`
- `src/lib/inbox-actions.ts`: the wording to match ("isn't the file its name says it is")

**Test**

`src/lib/request-actions.test.ts`: `vi.mock("@/lib/documents", async (o) => ({ ...(await o()), ingest: vi.fn() }))`; call `submitDocument({}, form)` with `new File([new Uint8Array(16)], "scan.png", { type: "image/png" })` (16 zero bytes, since a zero-byte file stops at "Choose a document to file."); expect `{ error: "scan.png isn't the file its name says it is." }`, `ingest` not called, and `select count(*)` of `requests` and of `rate_limits` both 0.

## F-11 Inbox: refuse a non-UUID id in updateItem without a query

**Goal**

`fileOf`, `getItem` and `discard` check the id with `isId` (`src/lib/inbox.ts:81, 92, 159`), but `updateItem` sends any string to `where id = $1` (`src/lib/inbox.ts:120-140`), so a bad id makes Postgres throw "invalid input syntax for type uuid" instead of returning `undefined`.

**Acceptance criteria**

- [ ] `updateItem("not-a-uuid", { status: "failed" })` resolves to `undefined` without throwing
- [ ] `updateItem` with a valid but unknown UUID resolves to `undefined`
- [ ] `updateItem` on a received row writes the fields given, including the jsonb `review`, and returns the parsed row

**Constraints**

- Changes only `src/lib/inbox.ts` and `src/lib/inbox.test.ts`.
- No new dependency. `src/lib/inbox.test.ts` is a new file; use PGlite as `src/inngest/document-approval.test.ts` does.

**Related code and docs**

- `src/inngest/document-approval.ts`: the steps that call `updateItem`
- `src/lib/inbox-actions.ts:117`: marks rows failed after a failed send

**Test**

`src/lib/inbox.test.ts`: `expect(await updateItem("abc", { status: "failed" })).toBeUndefined()`; the same with `randomUUID()`; and after `receive(...)`, `(await updateItem(id, { review: ["total"] }))?.review` equals `["total"]`.

## F-12 Reminders: don't send "check " with no fields named

**Goal**

The reminder message always ends in `check ${item.review.join(", ")}` (`src/inngest/reminders.ts:40`). A waiting row whose `review` is null becomes `[]` (line 33), so reviewers get "…has waited over a day for review: check " with nothing after it.

**Acceptance criteria**

- [ ] A waiting document with no review fields gets exactly `<name> has waited over a day for review.`, with no colon and no "check"
- [ ] A document with review fields still gets `<name> has waited over a day for review: check total, due`
- [ ] Each reminder is still its own step

**Constraints**

- Changes only `src/inngest/reminders.ts` and `src/inngest/reminders.test.ts`.
- No new dependency.

**Related code and docs**

- `src/lib/inbox.ts`: `waitingSince` and the nullable `review` column
- `src/inngest/reminders.test.ts:48`: the existing run to extend

**Test**

`src/inngest/reminders.test.ts`: a waiting row with no review gets a notification whose message equals `${name} has waited over a day for review.`; a row with `["total","due"]` gets one containing `"check total, due"`.

## F-13 Submit request: don't blame the connection for a bad API answer

**Goal**

`submitRequest` parses the 201 body with `PostResponse.parse` inside the same try as the fetch (`src/lib/submit-request.ts:46`), so a body that doesn't fit is reported as "The request could not be filed. Check your connection." (line 52), the wrong message for a server answer.

**Acceptance criteria**

- [ ] A 2xx answer whose body isn't a `WorkRequest` returns `status: "error"` and `message: "The request was filed, but WorkBot could not read the server's answer."`
- [ ] A network error still returns the "Check your connection." message
- [ ] A non-2xx answer still names its HTTP status

**Constraints**

- Changes only `src/lib/submit-request.ts` and `src/lib/submit-request.test.ts`.
- No new dependency.

**Related code and docs**

- `src/app/api/requests/types.ts`: `PostResponse`

**Test**

`src/lib/submit-request.test.ts`: a fake fetch returning `Response.json({ id: 1 }, { status: 201 })` gives `message` equal to `The request was filed, but WorkBot could not read the server's answer.`; a fetch that throws `TypeError` gives one containing "connection"; a 500 still contains "500".

## F-14 Conversations: keep the valid chats when one stored entry is bad

**Goal**

`getConversations` parses the whole stored array with one schema (`src/lib/conversations.ts:56-57`), so one malformed conversation makes all of them read as none, and the next `saveConversation` (line 133) writes that empty list back, deleting every chat in the browser.

**Acceptance criteria**

- [ ] When one stored entry is malformed, the others are still returned, in their stored order
- [ ] Saving after that keeps the valid conversations and drops only the bad one
- [ ] Data that isn't JSON, or isn't an array, still reads as no conversations

**Constraints**

- Changes only `src/lib/conversations.ts` and `src/lib/conversations.test.ts`.
- No new dependency. Keep the cache-by-raw-string behavior (lines 37-62).

**Related code and docs**

- `src/lib/conversations.test.ts:96`: "reads missing or unreadable data as no conversations"

**Test**

`src/lib/conversations.test.ts`: store `[good, { id: 1 }]`; `getConversations().map(c => c.id)` equals `[good.id]`, and after `saveConversation("new", msgs)` the stored list contains both `"new"` and `good.id`.

## F-15 Tracing: record a stream that fails without an error part

**Goal**

`wrapStream` records a streamed call only in the TransformStream's `flush` (`src/lib/tracing.ts:189-193`). When the provider's stream errors or is cancelled instead of sending an `error` part, `flush` never runs and no trace is written, so the failure is missing from the watch's failure rate.

**Acceptance criteria**

- [ ] A model whose stream errors midway (`controller.error(...)`) leaves exactly one trace with `ok: false` and the error's message
- [ ] A stream that finishes normally is still recorded once, and only once
- [ ] The error still reaches the caller

**Constraints**

- Changes only `src/lib/tracing.ts` and `src/lib/tracing.test.ts`.
- No new dependency. The fix wraps the stream so an upstream error or a cancel is recorded, and every stream is recorded exactly once.

**Related code and docs**

- `src/lib/tracing.test.ts:139`: "records a stream that carries an error part as failed", the pattern to follow
- `src/inngest/watch.ts`: reads the failure rate from these traces

**Test**

`src/lib/tracing.test.ts`: call `traced(model).doStream({ prompt: [...] })` directly, where `model.doStream` returns `{ stream: new ReadableStream({ start(c) { c.enqueue({ type: "text-start", id: "t" }); c.error(new Error("socket closed")); } }) }`; read `result.stream.getReader()` until it rejects and `await expect(...).rejects.toThrow("socket closed")`; then `vi.waitFor` until `select ok, error from traces` has one row, `{ ok: false, error: "socket closed" }`.

## F-16 Calculator: cap the expression so nesting can't overflow the stack

**Goal**

`calculate` takes input of any length (`src/lib/tools/calculator.ts:16-17`), and its parser recurses once per parenthesis or unary sign (lines 46-80), so `"-".repeat(100000) + "1"` throws a raw `RangeError: Maximum call stack size exceeded` back to the model.

**Acceptance criteria**

- [ ] An expression over 1,000 characters throws `The expression is too long.` before it is tokenized
- [ ] Nesting deeper than 100 levels of parentheses or unary signs throws `The expression is nested too deeply.`, never a `RangeError`
- [ ] `5 % 0` is refused as not a finite number (untested today)

**Constraints**

- Changes only `src/lib/tools/calculator.ts` and `src/lib/tools/calculator.test.ts`.
- No new dependency.

**Related code and docs**

- `src/lib/tools.ts`: the `calculator` tool, whose input is an unbounded string (line 17)

**Test**

`src/lib/tools/calculator.test.ts`: `calculate("1+".repeat(600) + "1")` throws `The expression is too long.`; `calculate("(".repeat(101) + "1" + ")".repeat(101))` throws `/nested too deeply/` and not a `RangeError`; `calculate("(".repeat(100) + "1" + ")".repeat(100))` equals 1; `calculate("5 % 0")` throws `/not a finite number/`.

## F-17 Web: decode entities without crashing on an invalid code point

**Goal**

`decodeEntities` calls `String.fromCodePoint(Number(code))` on any `&#digits;` (`src/lib/tools/web.ts:279`), so a page containing `&#99999999;` makes `extractText`, and with it `readPage` and the `read_url` tool, throw `RangeError: Invalid code point`. Hex entities such as `&#x27;` are left undecoded.

**Acceptance criteria**

- [ ] `extractText("<p>a &#99999999; b</p>").text` equals `a &#99999999; b`: an invalid code point stays as typed
- [ ] `&#x27;` and `&#X41;` decode to `'` and `A`
- [ ] The existing entity, title and cap tests still pass

**Constraints**

- Changes only `src/lib/tools/web.ts` and `src/lib/tools/web.test.ts`.
- No new dependency.

**Related code and docs**

- `src/lib/scrape.ts`: `decode`, a sibling with the same crash, fixed separately in F-18

**Test**

`src/lib/tools/web.test.ts`: `extractText("<p>a &#99999999; b</p>").text` is `a &#99999999; b`, and `extractText("<p>it&#x27;s &#X41;</p>").text` is `it's A`.

## F-18 Scrape: keep nextLink working when a link has a bad entity

**Goal**

`decode` calls `String.fromCodePoint` on any decimal or hex entity (`src/lib/scrape.ts:25-27`), and `nextLink` calls it on an anchor's text outside its try (line 60), so one `<a href="/x">&#x110000;</a>` makes `nextLink`, and the whole `scrape`, throw `RangeError`.

**Acceptance criteria**

- [ ] `nextLink` with an anchor whose text holds an out-of-range entity doesn't throw, and still finds a later `rel="next"` link
- [ ] Valid decimal and hex entities still decode, so `&raquo;` and `&#187;` both count as »
- [ ] An href holding a bad entity is skipped like any unparseable href

**Constraints**

- Changes only `src/lib/scrape.ts` and `src/lib/scrape.test.ts`.
- No new dependency.

**Related code and docs**

- `src/lib/scrape.test.ts:10`: the `describe("nextLink")` block

**Test**

`src/lib/scrape.test.ts`: `nextLink('<a href="/a">&#x110000;</a><a rel="next" href="/p2">2</a>', "https://ex.com/")` equals `"https://ex.com/p2"`; `nextLink('<a href="/n">Next &#187;</a>', base)` ends with `/n`; and `nextLink('<a rel="next" href="/a&#x110000;">1</a><a rel="next" href="/p2">2</a>', "https://ex.com/")` equals `"https://ex.com/p2"`.

## F-19 Browse: end with a result when a screenshot fails

**Goal**

`browse` takes a screenshot each step with no guard (`src/lib/browse.ts:208`), so when the page crashes the whole run rejects and loses its steps and usage, though actions report their failures as text (lines 138-170) and `spend` exists so a failing run can still be billed.

**Acceptance criteria**

- [ ] When `screenshot()` throws, `browse` resolves with `outcome` equal to `{ status: "stopped", reason: "Screenshot failed: <error message>" }`
- [ ] The result keeps the steps taken and the usage spent before the failure
- [ ] No model call is made after the failed screenshot

**Constraints**

- Changes only `src/lib/browse.ts` and `src/lib/browse.test.ts`.
- No new dependency. Use the fake `Browser` and mock model the tests already use.

**Related code and docs**

- `src/lib/browse.test.ts:183`: "records a failed goto in the history instead of throwing"
- `src/lib/browser-agent.ts`: the `Browser` type

**Test**

`src/lib/browse.test.ts`: build the browser as `{ ...fakeBrowser().browser, screenshot }`, where `screenshot` returns `PNG` once and then throws `new Error("Target closed")`; expect `outcome` to equal `{ status: "stopped", reason: "Screenshot failed: Target closed" }`, `steps` to have length 1, and the model to have been called once.

## F-20 Knowledge tools: cap the grep pattern's length

**Goal**

The `grep` tool accepts a pattern of any length (`src/lib/knowledge-tools.ts:145`) and `grep` compiles it with `new RegExp` (`src/lib/knowledge.ts:436`). These tools run in the public customer chat, so the regular expression's text is chosen by anyone and unbounded.

**Acceptance criteria**

- [ ] `src/lib/knowledge-tools.ts` exports `GREP_PATTERN_LENGTH = 200`
- [ ] A pattern of 201 characters returns an error result matching `/Invalid input/`, and one of exactly 200 is accepted
- [ ] The grep tool's description contains `at most 200 characters`, built from the constant

**Constraints**

- Changes only `src/lib/knowledge-tools.ts` and `src/lib/knowledge-tools.test.ts`.
- No new dependency. `src/lib/knowledge.ts` doesn't change.

**Related code and docs**

- `src/lib/tools.ts`: `runTool`, which turns a schema failure into an error result

**Test**

`src/lib/knowledge-tools.test.ts`: `await runTool(knowledgeTools(customerSections), "grep", { pattern: "a".repeat(201) })` gives `isError` true and a result matching `/Invalid input/`; `"a".repeat(200)` gives no error; and the `grep` tool's `description` contains `` `at most ${GREP_PATTERN_LENGTH} characters` ``.

## F-21 CLI: stop explain from printing a stack trace on a bad flag

**Goal**

`cli/explain.ts:12-18` calls `parseArgs` at the module's top level, outside `main()` and its `.catch` (lines 95-98), so `pnpm explain --bogus "q"` or `pnpm explain --model` with no value prints a Node stack trace instead of the usage. There is no `--help`.

**Acceptance criteria**

- [ ] `--bogus "q"` exits 1; stderr names the bad option and holds no stack frame (no line matching `/^\s+at /m`)
- [ ] `--model` with no value exits 1 with a one-line message and the usage, and no stack frame
- [ ] `--help` exits 0 and prints `Usage: pnpm explain "<question>" [--model <id>]`
- [ ] In no case above does stdout contain the banner line that starts `$ pnpm explain`

**Constraints**

- Changes only `cli/explain.ts` and `cli/explain.test.ts`.
- No new dependency. Nothing under `src/` changes. The test spawns `process.execPath --import tsx cli/explain.ts …`, with no network and no API key.

**Related code and docs**

- `cli/explain.ts`: the top-level `parseArgs` (lines 12-18) and the usage (line 21)
- `cli/browse.ts`: parses inside `main()`, so its errors reach the catch; the pattern to follow

**Test**

`cli/explain.test.ts`: spawn the CLI 3 times. `--bogus q`: status 1, stderr contains `--bogus` and doesn't match `/^\s+at /m`. `--model`: status 1, stderr contains `Usage: pnpm explain`. `--help`: status 0, stdout contains `Usage: pnpm explain`. In the first two, stdout doesn't match `/\$ pnpm explain/`.

## F-22 CLI: validate browse's --start URL before launching Chrome

**Goal**

`cli/browse.ts:24` only checks that `--start` is present, and `chromeBrowser` looks for a browser before it parses the URL (`src/lib/browser-agent.ts:198-205`), so `--start example.com` fails with "No browser found" or a bare "Invalid URL" that doesn't name the flag. There is no `--help`.

**Acceptance criteria**

- [ ] `--start example.com "find x"` exits 1 and stderr is exactly `--start must be an http or https URL.`, with no "No browser found"
- [ ] `--start ftp://example.com "find x"` exits 1 with the same message
- [ ] `--help` exits 0 and prints `Usage: pnpm browse`
- [ ] The `--start` check runs before the `--steps` check, which still rejects `--steps 0`

**Constraints**

- Changes only `cli/browse.ts` and `cli/browse.test.ts`.
- No new dependency. Nothing under `src/` changes. No test launches a browser or reaches the network.

**Related code and docs**

- `cli/browse.ts`: `USAGE` (line 12) and the checks (lines 16-29)
- `src/lib/browser-agent.ts`: `chromeBrowser` (lines 194-205), read only

**Test**

`cli/browse.test.ts`: spawn `node --import tsx cli/browse.ts`; `--start example.com "find x"` and `--start ftp://example.com "find x"` give status 1 and stderr `--start must be an http or https URL.`; `--help` gives status 0 and `Usage: pnpm browse`; `--start https://example.com --steps 0 "find x"` gives status 1 and `--steps must be a whole number of 1 or more.`

## F-23 CLI: reject a non-http URL and add --help to scrape

**Goal**

`cli/scrape.ts:31-32` accepts any positional as the URL, and `scrape()` never checks it up front (`src/lib/scrape.ts:157-182`), so `pnpm scrape example.com` fails deep in the fetch with an unclear message, and `--help` fails as an unknown option.

**Acceptance criteria**

- [ ] `example.com` exits 1 and stderr contains `The URL must start with http:// or https://.` and then `Usage: pnpm scrape`
- [ ] `--help` exits 0 and prints the usage
- [ ] `https://x.example --pages 0` still exits 1 with `--pages must be a whole number of 1 or more.`, before any fetch

**Constraints**

- Changes only `cli/scrape.ts` and `cli/scrape.test.ts`.
- No new dependency. Nothing under `src/` changes. No test reaches the network.

**Related code and docs**

- `cli/scrape.ts`: `USAGE` (line 11) and `count` (lines 13-20)
- `src/lib/scrape.ts`: what `scrape()` validates (lines 157-182)

**Test**

`cli/scrape.test.ts`: spawn the CLI; `example.com` gives status 1 and stderr containing `The URL must start with http:// or https://.`; `--help` gives status 0 and `Usage: pnpm scrape`; `https://x.example --pages 0` gives status 1 and `--pages must be`.

## F-24 CLI: bound chat's --temperature and --max-tokens, add --help

**Goal**

`numberFlag` in `cli/chat.ts:273-278` only checks `Number.isFinite`, so `--max-tokens 0`, `-5` or `1.5` and `--temperature 7` are accepted and fail later at the provider. `--help` is rejected as an unknown option (lines 35-45).

**Acceptance criteria**

- [ ] `--max-tokens` that isn't a whole number of 1 or more (`0`, `1.5`, `--max-tokens=-5`) exits 1 with exactly `--max-tokens must be a whole number of 1 or more.`
- [ ] `--temperature` outside 0 to 1 (`7`, `--temperature=-0.1`) exits 1 with exactly `--temperature must be a number from 0 to 1.`; `--temperature 0.5` exits 0
- [ ] `--help` exits 0 and prints `Usage: pnpm chat`, the flags and the slash commands in `HELP` (lines 23-32)
- [ ] Each rejection happens before a provider is created and before stdin is read

**Constraints**

- Changes only `cli/chat.ts` and `cli/chat.test.ts`.
- No new dependency. Nothing under `src/` changes. No test calls a model: the test spawns the CLI with `/exit` on stdin.

**Related code and docs**

- `cli/chat.ts`: `numberFlag` (lines 273-278), its callers (lines 53-54) and `fail` (lines 280-283)

**Test**

`cli/chat.test.ts`: spawn `node --import tsx cli/chat.ts` with `input: "/exit\n"`, using the `=` form for negative values; expect status 1 and each exact message for the bad values, status 0 for `--temperature 0.5`, and status 0 with `Usage: pnpm chat` for `--help`.

## F-25 CLI: make video reject a directory and --every Infinity

**Goal**

`cli/video.ts:36` uses `existsSync`, so a directory passes and fails later inside ffprobe, and `cli/video.ts:38` uses `!(every > 0)`, so `--every Infinity` becomes `fps=1/Infinity` in ffmpeg (`src/lib/video.ts:54`). There is no `--help`.

**Acceptance criteria**

- [ ] `cli` (a directory) exits 1 with exactly `cli isn't a file.`, without running ffprobe or ffmpeg (check with `statSync(file).isFile()`)
- [ ] `package.json --every Infinity` exits 1 with `--every must be a number of seconds.`
- [ ] `--help` exits 0 and prints `Usage: pnpm video`
- [ ] `missing.mp4` still exits 1 with `No file at missing.mp4.`

**Constraints**

- Changes only `cli/video.ts` and `cli/video.test.ts`.
- No new dependency. Nothing under `src/` changes. Every case fails before `duration()`, so the test needs no ffmpeg.

**Related code and docs**

- `cli/video.ts`: the file and `--every` checks (lines 32-38)
- `src/lib/video.ts`: `extractFrames` builds the `fps=1/${every}` filter (lines 42-54)

**Test**

`cli/video.test.ts`: spawn the CLI with an env whose `PATH` has no ffmpeg, and expect the status and message for `cli`, `package.json --every Infinity`, `--help` and `missing.mp4`.

## F-26 CLI: make extract reject an empty --as and a missing file clearly

**Goal**

`cli/extract.ts:28` checks `givenKind && !KINDS.includes(givenKind)`, so `--as ""` skips the check and quietly triggers a paid classify call, and a missing file surfaces as a raw `ENOENT` from `fromPath` (`src/lib/extract.ts:126-135`). There is no `--help`.

**Acceptance criteria**

- [ ] `x.pdf --as receipt` exits 1 with stderr containing `Unknown kind "receipt". Use one of: invoice, email, letter, job.`, and `x.pdf --as ""` with `Unknown kind "". Use one of: invoice, email, letter, job.`, both before `fromPath` and before any model
- [ ] `missing.pdf --as invoice` exits 1 with `No file at missing.pdf.`, not `ENOENT` (an `existsSync` check for a path that isn't a URL, before `fromPath`)
- [ ] `--help` exits 0 and prints `Usage: pnpm extract`

**Constraints**

- Changes only `cli/extract.ts` and `cli/extract.test.ts`.
- No new dependency. Nothing under `src/` changes. Every case fails before a model is used.

**Related code and docs**

- `cli/extract.ts`: the checks (lines 25-34)
- `cli/video.ts`: the "No file at" check to mirror (line 36)

**Test**

`cli/extract.test.ts`, spawning with `spawnSync(process.execPath, ["--import", "tsx", "<the cli file>", ...args], { encoding: "utf8" })`: `x.pdf --as receipt` gives status 1 and stderr containing `Unknown kind "receipt". Use one of: invoice, email, letter, job.`; `x.pdf --as ""` gives stderr containing `Unknown kind ""`; `missing.pdf --as invoice` gives status 1, `No file at missing.pdf.` and no `ENOENT`; `--help` gives status 0 and `Usage: pnpm extract`.

## F-27 CLI: make extract:eval reject flags instead of ignoring them

**Goal**

`cli/extract-eval.ts:26-37` never reads `process.argv`, so `pnpm extract:eval --only invoice` or a typo silently launches Chrome and makes 36 paid Haiku calls over all 18 documents (cost note at lines 6-7).

**Acceptance criteria**

- [ ] `--bogus` exits 1 with stderr containing `--bogus` and `Usage: pnpm extract:eval`, and neither output contains `| Document |` (the table header) or `No Chrome`
- [ ] An extra positional exits 1 the same way
- [ ] `--help` exits 0, prints `Usage: pnpm extract:eval` and `2 Haiku calls per document`, and launches nothing

**Constraints**

- Changes only `cli/extract-eval.ts` and `cli/extract-eval.test.ts`.
- No new dependency. Nothing under `src/` changes. No test launches Chrome or calls a model.

**Related code and docs**

- `cli/extract-eval.ts`: `main` starts with `findBrowser()` (lines 26-37)
- `cli/scrape.ts`: the strict `parseArgs` pattern (lines 24-32)

**Test**

`cli/extract-eval.test.ts`, spawning with `spawnSync(process.execPath, ["--import", "tsx", "<the cli file>", ...args], { encoding: "utf8" })`: `--bogus` gives status 1, stderr containing `--bogus` and `Usage: pnpm extract:eval`, and no `| Document |` or `No Chrome` in either output; `extra` gives status 1; `--help` gives status 0 and stdout containing `Usage: pnpm extract:eval` and `2 Haiku calls per document`.

## F-28 CLI: add --help and strict arguments to compare:retrieval

**Goal**

`cli/compare-retrieval.ts:1-4` says the command "spends money: run it once, with a go", yet `main()` (lines 18-31) ignores its arguments, so `pnpm compare:retrieval --help` starts the paid 20-answer run.

**Acceptance criteria**

- [ ] `--help` exits 0, and stdout contains `Usage: pnpm compare:retrieval` and `spends money` and no `Comparing`
- [ ] `--bogus` exits 1 with `--bogus` in stderr, and no `Comparing` in stdout
- [ ] A positional such as `foo` exits 1, with no `Comparing`

**Constraints**

- Changes only `cli/compare-retrieval.ts` and `cli/compare-retrieval.test.ts`.
- No new dependency. Nothing under `src/` changes. No test calls a model or Voyage.

**Related code and docs**

- `cli/compare-retrieval.ts`: `main` (lines 18-31)
- `src/lib/compare-retrieval.ts`: what a real run does, read only

**Test**

`cli/compare-retrieval.test.ts`, spawning with `spawnSync(process.execPath, ["--import", "tsx", "<the cli file>", ...args], { encoding: "utf8" })`: `--help` gives status 0, `Usage: pnpm compare:retrieval` and `spends money` in stdout and no `Comparing`; `--bogus` gives status 1, `--bogus` in stderr and no `Comparing`; `foo` gives status 1 and no `Comparing`.

## F-29 Eval: remove the unlabeled PDF from the extraction eval folder

**Goal**

`content/eval/documents/Invoice INV-4471.pdf` was committed in 1c2d549 but isn't a key in `content/eval/documents/expected.json`, and `cli/extract-eval.ts:3-6` says the eval renders PDFs from HTML so there are "no binary files in the repository".

**Acceptance criteria**

- [ ] `content/eval/documents/Invoice INV-4471.pdf` is gone
- [ ] A test fails when any file in `content/eval/documents` other than `expected.json` isn't a key of `expected.json`
- [ ] The same test fails when any file there ends in `.pdf`, `.png` or `.jpg`

**Constraints**

- Changes only `content/eval/documents/Invoice INV-4471.pdf` and `content/eval/documents.test.ts`.
- No new dependency. `expected.json` doesn't change.

**Related code and docs**

- `cli/extract-eval.ts`: the no-binary rule (lines 3-7) and how files are read (lines 44-48)
- `src/lib/extract-eval.test.ts`: checks only that each label has a file (lines 141-146)

**Test**

`content/eval/documents.test.ts`: read the folder with `readdirSync`, ignoring `.DS_Store`, and the keys of `expected.json`; expect the sorted files minus `expected.json` to equal the sorted keys, and no name to match `/\.(pdf|png|jpe?g)$/i`.

## F-30 Eval: fix email-4's impossible "15 days past due" date

**Goal**

`content/eval/documents/email-4.txt` is dated 18 November 2026 (line 3) and says invoice BW-0912, "issued on 3 October 2026", is "now 15 days past due" (line 8), which is 46 days. Change the issue date to 3 November 2026, so the email is consistent and its subject, date and labels stay as they are.

**Acceptance criteria**

- [ ] The issue date plus the stated days past due equals the email's `Date:` header
- [ ] "tomorrow, 19 November" is still the day after the `Date:` header
- [ ] Only the issue date changes: the subject still reads `Reminder: invoice BW-0912 is 15 days past due`, so its `expected.json` entry still holds

**Constraints**

- Changes only `content/eval/documents/email-4.txt` and `content/eval/email-dates.test.ts`.
- No new dependency. `expected.json` doesn't change.

**Related code and docs**

- `content/eval/documents/email-4.txt`: lines 3, 4 and 8
- `content/eval/documents/expected.json`: the email-4 labels

**Test**

`content/eval/email-dates.test.ts`: parse `Date:`, `issued on <d M Y>`, `(\d+) days past due` and `tomorrow, (\d+ \w+)` from `email-4.txt`; expect the issue date plus N days to equal the Date, tomorrow to equal the Date plus 1 day, and the subject to contain `invoice BW-0912 is 15 days past due`.

## F-31 Knowledge base: fix references to a title that doesn't exist

**Goal**

`content/knowledge/it/laptop-setup.md:21` and `content/knowledge/people/your-first-week.md:21` cite "the **Acceptable use** policy", but its title is "Acceptable use of company systems" (`content/knowledge/policies/acceptable-use.md:2`). Every other bold `**X** policy|guide` reference matches a title exactly.

**Acceptance criteria**

- [ ] Every `**<name>** (policy|guide|manual)` in `content/knowledge/**/*.md` names the exact `title:` of an existing document
- [ ] Both documents cite "**Acceptable use of company systems** policy"
- [ ] `pnpm test src/lib/knowledge.test.ts` still passes

**Constraints**

- Changes only `content/knowledge/it/laptop-setup.md`, `content/knowledge/people/your-first-week.md` and `content/knowledge-references.test.ts`.
- No new dependency. No slug or title changes. Follow `content/knowledge/AGENTS.md`.

**Related code and docs**

- `content/knowledge/AGENTS.md`: the writing and consistency rules (lines 43-52)
- `src/lib/knowledge.ts`: `readKnowledge` returns the titles, read only

**Test**

`content/knowledge-references.test.ts`: load the documents with `readKnowledge()`, collect the titles, and for each body expect every `/\*\*([^*]+)\*\* (policy|guide|manual)/g` match to be a title, with the message `${doc.path}: ${name}`.

## F-32 Eval: label the issue date on the 4 invoices that lack it

**Goal**

Only `invoice-4.html` labels `issued` in `content/eval/documents/expected.json` (line 37), though `invoice-1.html:39`, `invoice-2.html:20`, `invoice-3.html:41` and `invoice-5.html:35` (day-first, "20/10/2026") all print one, so the eval never scores the issue date of 4 of its 5 invoices.

**Acceptance criteria**

- [ ] Every `kind: "invoice"` entry has `issued` as an ISO date: `2026-10-01`, `2026-10-16`, `2026-11-03`, `2026-10-14` and `2026-10-20`
- [ ] `pnpm test src/lib/extract-eval.test.ts` still passes
- [ ] No other label changes

**Constraints**

- Changes only `content/eval/documents/expected.json` and `content/eval/invoice-labels.test.ts`.
- No new dependency. The documents don't change.

**Related code and docs**

- `content/eval/documents/invoice-*.html`: the printed dates
- `src/lib/document-model.ts`: the invoice schema's `issued` field, read only

**Test**

`content/eval/invoice-labels.test.ts`: parse `expected.json`, expect each invoice's `fields.issued` to match `/^\d{4}-\d{2}-\d{2}$/`, and expect the map of every `kind: "invoice"` file to its `fields.issued` to equal `{ "invoice-1.html": "2026-10-01", "invoice-2.html": "2026-10-16", "invoice-3.html": "2026-11-03", "invoice-4.html": "2026-10-14", "invoice-5.html": "2026-10-20" }`.

## F-33 Eval: ground the hr-grievance golden case in the code of conduct

**Goal**

In `content/eval/golden.json`, `purchase-approval` (line 71) and `system-down` (line 104) tie their criteria to a named policy, but `hr-grievance` (lines 83-97) cites none, though `content/knowledge/policies/code-of-conduct.md:13` is the rule it tests.

**Acceptance criteria**

- [ ] `hr-grievance`'s first criterion ends with "per the code of conduct"
- [ ] A test expects each `kind: "escalation"` case to have a criterion matching `per the (.+?) policy|per the (code of conduct)`, naming a `policies/` document's title (case-insensitive)
- [ ] `pnpm test src/lib/eval.test.ts` still passes

**Constraints**

- Changes only `content/eval/golden.json` and `content/eval/golden-sources.test.ts`.
- No new dependency. `src/lib/eval.ts` doesn't change, and no other case changes.

**Related code and docs**

- `content/eval/golden.json`: lines 66-108
- `content/knowledge/policies/code-of-conduct.md`: line 13

**Test**

`content/eval/golden-sources.test.ts`: parse with `Golden` from `@/lib/eval` and load the policy titles with `readSection("policies")`; for each escalation case expect a named policy to be found and to exist.

## F-34 Site: add a not-found page in the site's own style

**Goal**

`site/src/app` holds only `layout.tsx`, `page.tsx`, `globals.css` and `icon.svg`, so a missing URL on the public site falls back to Next's default 404, without the site's typography or a way back.

**Acceptance criteria**

- [ ] `site/src/app/not-found.tsx` renders an `h1` reading `Page not found`, a `<p>` reading `That page doesn't exist on the WorkBot site.`, and a link reading `Back to WorkBot` with `href="/"`
- [ ] It uses the site's container (`max-w-5xl px-6`, as `page.tsx:21`) and its `text-muted` token, and no client code
- [ ] `pnpm --filter workbot-site check` passes

**Constraints**

- Changes only `site/src/app/not-found.tsx` and `site/src/app/not-found.test.tsx`.
- No new dependency. `site/package.json` doesn't change; run the test from the root with `pnpm test site/src/app/not-found.test.tsx`. No import from the root `src/`.

**Related code and docs**

- `site/AGENTS.md`: static content only, no root `src/` imports (lines 6-16)
- `site/src/app/page.tsx`: the layout and classes to match

**Test**

`site/src/app/not-found.test.tsx`: `renderToStaticMarkup(<NotFound />)` contains `>Page not found<`, `That page doesn&#x27;t exist on the WorkBot site.`, `href="/"`, `Back to WorkBot`, `max-w-5xl px-6` and `text-muted`.

## F-35 README: document the terminal commands and test them

**Goal**

`README.md` names only one command, `pnpm inngest` (line 48), and says nothing of the CLI scripts in `package.json` (`chat`, `explain`, `knowledge:index`, `compare:retrieval`, `browse`, `scrape`, `extract`, `eval`, `extract:eval`, `video`) or of which of them spend money.

**Acceptance criteria**

- [ ] `README.md` has a "Terminal tools" table with one row per `package.json` script whose command runs `cli/*.ts`, written ``| `pnpm <name>` | <usage> | paid |`` or `... | free |`
- [ ] A test fails when such a script has no row, or when the README names a `pnpm <word>` that is neither a script nor one of `install`, `add`, `exec`, `dlx`, `run`
- [ ] The test checks that every backticked `UPPER_CASE` name in the README exists in `.env.example`

**Constraints**

- Changes only `README.md` and `scripts/readme.test.ts`.
- No new dependency. `package.json`, `.env.example` and every AGENTS.md stay unchanged.

**Related code and docs**

- `package.json`: the `scripts` block
- `cli/*.ts`: each header comment gives the usage and the cost. Paid on the API key: `browse`, `compare:retrieval`, `eval`, `extract`, `extract:eval`, `scrape` and `video`. `chat` is free on its default `claude-cli` provider and paid with `--provider anthropic`; `knowledge:index` is free without `VOYAGE_API_KEY`; for `explain`, read `src/lib/explainer.ts`.

**Test**

`scripts/readme.test.ts`: read `README.md`, `package.json` and `.env.example`; for each script whose command matches `/cli\/[\w-]+\.ts/`, expect a README line starting ``| `pnpm <name>`` and ending `| paid |` or `| free |`; expect every `pnpm ([a-z:]+)` in the README to be a script or one of `install, add, exec, dlx, run`; expect every backticked `/^[A-Z][A-Z0-9_]{2,}$/` name to be in `.env.example`.

## F-36 Policies: show an empty state when there are no policies

**Goal**

`PolicyTable` always renders a table header and maps `policies` with no fallback (`src/app/policies/_components/policy-table.tsx:14-25`), so an empty list shows a headed table with no rows.

**Acceptance criteria**

- [ ] `PolicyTable` with `policies={[]}` renders "No policies yet." and no `<table`
- [ ] With policies, the Policy / Owner / Updated table renders as before
- [ ] The empty state uses the muted, dashed-border style of `src/app/admin/_components/overview.tsx:52`

**Constraints**

- Changes only `src/app/policies/_components/policy-table.tsx` and `src/app/policies/_components/policy-table.test.tsx`.
- No new dependency. It stays a Server Component.

**Related code and docs**

- `src/app/policies/page.tsx`: passes `listPolicies()` to the table
- `src/app/admin/_components/overview.tsx`: the empty-state pattern

**Test**

`src/app/policies/_components/policy-table.test.tsx`: `renderToStaticMarkup(<PolicyTable policies={[]} />)` contains "No policies yet." and `border-dashed`, and not `<table`; the existing tests still pass.

## F-37 Policy page: add a policy-specific not-found view

**Goal**

An unknown slug calls `notFound()` (`src/app/policies/[slug]/page.tsx:35`), which falls through to the root `src/app/not-found.tsx:15-21`: "Page not found", a link to "/" only, and no site header.

**Acceptance criteria**

- [ ] The new not-found renders an `<h1>` "Policy not found"
- [ ] It links to `/policies`
- [ ] It renders `SiteHeader`, so the main navigation (`aria-label="Main"`) is present

**Constraints**

- Changes only `src/app/policies/[slug]/not-found.tsx` and `src/app/policies/[slug]/not-found.test.tsx`.
- No new dependency. Server Component. `src/app/not-found.tsx` stays unchanged.

**Related code and docs**

- `src/app/not-found.tsx`: the layout and wording to follow
- `src/components/site-header.test.tsx`: `SiteHeader` renders with `renderToStaticMarkup`

**Test**

`src/app/policies/[slug]/not-found.test.tsx`: render the default export; expect `/<h1[^>]*>Policy not found<\/h1>/`, `href="/policies"` and `aria-label="Main"`.

## F-38 Request detail: add a request-specific not-found view

**Goal**

`RequestDetail` calls `notFound()` for an unknown id (`src/app/requests/[id]/_components/request-detail.tsx:33`), so the visitor gets the generic root page (`src/app/not-found.tsx:15-21`), with no header and no way back to the request list.

**Acceptance criteria**

- [ ] It renders an `<h1>` "Request not found" and a `<p>` reading `This request doesn't exist or was deleted.`
- [ ] It links to `/requests` ("All requests")
- [ ] It renders `SiteHeader`

**Constraints**

- Changes only `src/app/requests/[id]/not-found.tsx` and `src/app/requests/[id]/not-found.test.tsx`.
- No new dependency. Server Component. `request-detail.tsx` stays unchanged.

**Related code and docs**

- `src/app/requests/[id]/_components/request-detail.test.tsx:65`: checks that an unknown id throws the not-found interrupt
- `src/app/requests/[id]/page.tsx:23-28`: the "← All requests" link to match

**Test**

`src/app/requests/[id]/not-found.test.tsx`: render the default export; expect `/<h1[^>]*>Request not found<\/h1>/`, `This request doesn&#x27;t exist or was deleted.`, `/href="\/requests"[^>]*>[^<]*All requests/` and `aria-label="Main"`.

## F-39 Admin: add an error boundary that keeps the admin navigation

**Goal**

The only error boundary is the root `src/app/error.tsx:25-42`, so an error in any admin page replaces the whole admin layout (`src/app/admin/layout.tsx:8-12`) and the admin navigation disappears.

**Acceptance criteria**

- [ ] `src/app/admin/error.tsx` is a Client Component taking `{ error, retry }` like `src/app/error.tsx`, rendering an `<h2>` "This page couldn't load"
- [ ] When `error` has a `digest`, it shows "Reference: <digest>"; otherwise there is no "Reference:" text
- [ ] It renders a "Try again" button and a link to `/admin`

**Constraints**

- Changes only `src/app/admin/error.tsx` and `src/app/admin/error.test.tsx`.
- No new dependency. `src/app/error.tsx` stays unchanged.

**Related code and docs**

- `src/app/error.tsx`: the digest handling and the `retry` prop (see `node_modules/next/dist/docs/` for the error file convention)
- `src/app/admin/layout.tsx`: the layout this boundary renders inside

**Test**

`src/app/admin/error.test.tsx`: render with `Object.assign(new Error("x"), { digest: "abc123" })` and expect the heading, "Reference: abc123", `/<button[^>]*>Try again</` and `href="/admin"`; render with `new Error("x")` and expect no "Reference:".

## F-40 Chat: show an empty state in the conversations sidebar

**Goal**

The sidebar maps `conversations` with no fallback (`src/app/chat/_components/conversations-view.tsx:52-85`), so a first-time visitor sees an empty list under "New chat" and no hint of what goes there.

**Acceptance criteria**

- [ ] With no stored conversations, the `Conversations` nav contains "No saved chats yet."
- [ ] With one stored conversation, the message is gone and its title is listed

**Constraints**

- Changes only `src/app/chat/_components/conversations-view.tsx` and `src/app/chat/_components/conversations-view.test.tsx`.
- No new dependency. `src/lib/conversations.ts` stays unchanged; mock it in the test.

**Related code and docs**

- `src/lib/conversations.ts:70`: `getServerConversations`, the snapshot a static render uses
- `src/app/settings/_components/clear-chats.test.tsx`: how a `useSyncExternalStore` component is rendered here

**Test**

`src/app/chat/_components/conversations-view.test.tsx`: mock `@/lib/conversations` with a hoisted `list`, exporting `getServerConversations: () => list`, `getConversations: () => list`, `subscribe: () => () => {}`, `saveConversation: vi.fn()` and `deleteConversation: vi.fn()` (a static render reads `getServerConversations`, lines 21-25); with `[]` the markup contains `No saved chats yet.` inside `aria-label="Conversations"`; with `[{ id: "c1", title: "Leave policy", messages: [] }]` it contains `Leave policy` and `aria-label="Delete conversation: Leave policy"`, and not `No saved chats yet.`.

## F-41 Settings: show a pending state on each memory's Forget button

**Goal**

Each "Forget" button is a plain `Button` with a `formAction` and no pending feedback (`src/app/settings/_components/memory-list.tsx:45-57`), so it can be clicked twice and gives no sign it is working. Use the shared `PendingButton`.

**Acceptance criteria**

- [ ] While idle, each Forget button shows "Forget", keeps `aria-label="Forget: <text>"` and is enabled
- [ ] While its form is pending, it is disabled, shows a spinner (`animate-spin`) and reads "Forgetting…"
- [ ] The existing grouping and empty-state tests still pass

**Constraints**

- Changes only `src/app/settings/_components/memory-list.tsx` and `src/app/settings/_components/memory-list.test.tsx`.
- No new dependency. `src/components/pending-button.tsx` stays unchanged, and `memory-list.tsx` stays a Server Component.

**Related code and docs**

- `src/components/pending-button.tsx`: spreads extra props such as `formAction` and `aria-label` onto the button
- `src/components/pending-button.test.tsx`: how `useFormStatus` is mocked

**Test**

`src/app/settings/_components/memory-list.test.tsx`: mock `react-dom`'s `useFormStatus` with a hoisted `pending`; idle gives `aria-label="Forget: ..."` and no `disabled=""`; pending gives `disabled=""`, `animate-spin` and "Forgetting…".

## F-42 Request detail: give the status buttons a pending state

**Goal**

The "Move to" buttons are plain submit `Button`s (`src/app/requests/[id]/_components/status-buttons.tsx:21-30`), so while `setStatus` runs they stay enabled and a status can be sent twice. Render each as a `PendingButton` with the busy label "Moving…".

**Acceptance criteria**

- [ ] While idle, the labels are still the other statuses in order (for example "In Progress", "Done" for an open request), in one form
- [ ] While the form is pending, every button is disabled and shows "Moving…"
- [ ] Each button still calls `setStatus(id, status)` with its own status

**Constraints**

- Changes only `src/app/requests/[id]/_components/status-buttons.tsx` and `src/app/requests/[id]/_components/status-buttons.test.tsx`.
- No new dependency. `src/components/pending-button.tsx` stays unchanged.

**Related code and docs**

- `src/components/pending-button.tsx`: passes `formAction` through and uses `useFormStatus`
- `src/app/requests/[id]/_components/request-detail.test.tsx:51`: also renders these buttons

**Test**

`src/app/requests/[id]/_components/status-buttons.test.tsx`: add a hoisted `useFormStatus` mock; keep the label-order and `formAction` tests; with pending, expect every `<button` to have `disabled=""` and contain "Moving…".

## F-43 New request: test the form's error and pending states

**Goal**

`RequestForm` marks invalid fields, shows each field's first error, keeps the typed values and disables Submit while pending (`src/app/requests/new/_components/request-form.tsx:31-42, 52-55, 108-111, 117-123`), but its tests only check the first render (`request-form.test.tsx:47-50`).

**Acceptance criteria**

- [ ] With `errors.title = ["Add a title."]`, the title input has `aria-invalid="true"` and `aria-describedby="title-error"`, and `<p id="title-error">` shows "Add a title."
- [ ] With `values.details = "Printer jam"`, the textarea is prefilled with it
- [ ] While pending, the submit button is disabled and reads "Submitting…"

**Constraints**

- Changes only `src/app/requests/new/_components/request-form.test.tsx`.
- No new dependency. No source change. Mock `react`'s `useActionState` (spreading the original) and `@/lib/request-actions`.

**Related code and docs**

- `src/lib/request-actions.ts:43-46`: the `SubmitRequestState` shape

**Test**

`src/app/requests/new/_components/request-form.test.tsx`: mock `useActionState` to return `[{ errors: { title: ["Add a title."] }, values: { title: "", details: "Printer jam", team: "support", priority: "high" } }, vi.fn(), true]`; expect `/<input[^>]*aria-invalid="true"[^>]*aria-describedby="title-error"/`, `id="title-error"` with "Add a title.", `>Printer jam</textarea>` and `/<button[^>]*disabled=""[^>]*>Submitting…/`.

## F-44 Request detail: let screen readers hear a Check badge's confidence

**Goal**

A document field's "Check" badge gives WorkBot's confidence only in its `title` attribute (`src/app/requests/[id]/_components/documents.tsx:70-81`), which touch, keyboard and screen-reader users never get.

**Acceptance criteria**

- [ ] A field under review with confidence 0.42 renders, inside its badge after "Check", `<span class="sr-only">WorkBot's confidence: 0.42</span>`
- [ ] A field under review with no score renders `<span class="sr-only">WorkBot didn't score this field</span>`
- [ ] Fields not under review have no Check badge and no sr-only text, and the badge's `title` stays

**Constraints**

- Changes only `src/app/requests/[id]/_components/documents.tsx` and `src/app/requests/[id]/_components/documents.test.tsx`.
- No new dependency. The visible badge still reads only "Check".

**Related code and docs**

- `src/app/requests/[id]/_components/documents.test.tsx:31`: the existing `DocumentFields` test and fixture

**Test**

`src/app/requests/[id]/_components/documents.test.tsx`: render `DocumentFields` with `{ ...DOCUMENT, data: { ...DOCUMENT.data, issued: "2026-10-01" }, review: ["number", "issued"], confidence: { number: 0.42 } }` (the fixture has no `issued` today); expect `WorkBot&#x27;s confidence: 0.42` inside `class="sr-only"`, `WorkBot didn&#x27;t score this field` inside `class="sr-only"`, and exactly 2 occurrences of `>Check`; the existing `title` assertion still passes.

## F-45 Admin traces: show a failed call's error text, not only a tooltip

**Goal**

In "Latest calls", a failed call's message exists only in the badge's `title` attribute (`src/app/admin/traces/_components/traces.tsx:219-229`), so it isn't visible on touch screens or with a keyboard. The inbox already shows a failure's error under its badge (`src/app/admin/inbox/_components/inbox-table.tsx:55-66`).

**Acceptance criteria**

- [ ] A failed trace with error "Overloaded" renders, under the "error" badge, `<span class="text-xs whitespace-normal text-muted-foreground">Overloaded</span>`, as the inbox does (`inbox-table.tsx:58-64`); the `title` stays
- [ ] A successful trace renders only the "ok" badge
- [ ] A failed trace with a null error renders the badge alone

**Constraints**

- Changes only `src/app/admin/traces/_components/traces.tsx` and `src/app/admin/traces/_components/traces.test.tsx`.
- No new dependency. `src/lib/tracing.ts` doesn't change.

**Related code and docs**

- `src/app/admin/traces/_components/traces.test.tsx:37,53`: the failed-trace fixture and its `title="Overloaded"` assertion

**Test**

`src/app/admin/traces/_components/traces.test.tsx`: in the existing test, expect `/>Overloaded</`; in a new `it` (so the existing counts don't change), record one ok trace and one failed trace with `error: null` and expect the markup not to contain `whitespace-normal`.

## F-46 Admin prompts: confirm when the traffic split is saved

**Goal**

`saveSplit` returns `{ saved: true }` on success (`src/lib/prompt-actions.ts:45`), but `SplitForm` renders only `state.error` (`src/app/admin/prompts/_components/split-form.tsx:79-83`), and the form isn't remounted when only the shares change, so a successful save gives no feedback.

**Acceptance criteria**

- [ ] With state `{ saved: true }`, the form shows `role="status"` with "Split saved."
- [ ] With state `{ error: "..." }`, the alert shows and "Split saved." doesn't
- [ ] With the initial state `{}`, neither shows

**Constraints**

- Changes only `src/app/admin/prompts/_components/split-form.tsx` and `src/app/admin/prompts/_components/split-form.test.tsx`.
- No new dependency. `src/lib/prompt-actions.ts` stays unchanged.

**Related code and docs**

- `src/lib/prompt-actions.ts:20-45`: what `saveSplit` returns
- `src/app/admin/prompts/_components/prompts.test.tsx`: renders the form through `Prompts`

**Test**

New `src/app/admin/prompts/_components/split-form.test.tsx`: mock `react`'s `useActionState` (spreading the original) to return a hoisted state, and mock `@/lib/prompt-actions`; `{ saved: true }` gives `/role="status"[^>]*>Split saved\./`; the error state gives `role="alert"` and no "Split saved."; `{}` gives neither.

## F-47 Request table: mark up the Created date as a time element

**Goal**

Every other date in the app is a `<time dateTime=…>`, but the request table's Created cell is plain text (`src/components/request-table.tsx:144-148`), and the shared table has no test file.

**Acceptance criteria**

- [ ] With `sort`, each row's Created cell renders `<time dateTime="<createdAt>">Mon D, YYYY</time>`
- [ ] Without `sort`, there is no Created header and no `<time`
- [ ] With `sort` on `title` ascending, the Request header has `aria-sort="ascending"` and links to `sort.hrefs.title`

**Constraints**

- Changes only `src/components/request-table.tsx` and `src/components/request-table.test.tsx`.
- No new dependency. The visible date format stays the same.

**Related code and docs**

- `src/app/requests/_components/request-list.tsx:64-75`: the caller that passes `sort`
- `src/app/admin/_components/overview.tsx:50`: a caller without `sort`

**Test**

New `src/components/request-table.test.tsx` with plain `WorkRequest` fixtures: with sort, expect `/<time dateTime="2026-10-01T09:00:00.000Z">Oct 1, 2026<\/time>/`; without, no `>Created<` and no `<time`; and `aria-sort="ascending"` on the Request header, linking to the fixture's `hrefs.title`.

## F-48 Chat: test the thinking, streaming and error states

**Goal**

`Chat` shows a "WorkBot is thinking" dot while submitted, swaps Send for Stop while streaming, and shows a rate-limit or generic error (`src/components/chat/chat.tsx:129-141, 160-168`), but its tests only render the idle, empty state (`chat.test.tsx:7-13`).

**Acceptance criteria**

- [ ] With status "submitted", the `aria-label="WorkBot is thinking"` indicator renders and Send is disabled
- [ ] With status "streaming", a "Stop" button renders and there is no submit "Send"
- [ ] An error whose message contains `Too many requests` shows `You've reached this hour's limit of messages. Try again later.` in `role="alert"`; any other error shows `Something went wrong. Try again.` in `role="alert"`

**Constraints**

- Changes only `src/components/chat/chat.test.tsx`.
- No new dependency. No source change. Mock `@ai-sdk/react`'s `useChat` with a hoisted return value.

**Related code and docs**

- `src/components/chat/chat.tsx:51-55`: the fields read from `useChat`

**Test**

`src/components/chat/chat.test.tsx`: mock `useChat` with a hoisted return value that defaults to `{ messages: [], status: "ready", error: undefined, sendMessage: vi.fn(), stop: vi.fn() }`, so the existing idle tests still pass; submitted gives the aria-label and `/<button[^>]*disabled=""[^>]*>Send/`; streaming gives `>Stop<` and no `>Send<`; `new Error("Too many requests")` gives `You&#x27;ve reached this hour&#x27;s limit of messages. Try again later.` and `new Error("boom")` gives `Something went wrong. Try again.`, each with `role="alert"`.

## F-49 Generated UI: link form field labels to their controls

**Goal**

`Field` renders a `<Label>` with no `htmlFor` (`src/components/generated-ui.tsx:106-113`), and the generated `Input`, `Textarea` and `Select` get no `id` (lines 459-512), so the controls in a generated form have no accessible name.

**Acceptance criteria**

- [ ] A generated Input labeled "Title" renders `<label for="X">Title</label>` and `<input id="X">` with the same X
- [ ] The same holds for a generated Textarea and Select
- [ ] The existing bound-value test (`value="New laptop"`) still passes

**Constraints**

- Changes only `src/components/generated-ui.tsx` and `src/components/generated-ui.test.tsx`.
- No new dependency. Nothing in `src/components/ui/` changes. The Checkbox, already wrapped in a `<label>`, stays as it is.

**Related code and docs**

- `src/components/generated-ui.test.tsx:127-152`: the Form/Input spec to extend
- `src/app/requests/new/_components/request-form.tsx:47-49`: the `Label htmlFor` plus `id` pattern

**Test**

`src/components/generated-ui.test.tsx`: a form spec with an Input "Title", a Textarea "Details" and a Select "Team"; for each, capture `/<label[^>]*for="([^"]+)"[^>]*>Title</` and expect the control to carry `id="<captured>"`.

## F-50 Voice line: announce error notices to screen readers

**Goal**

The voice line's notice, shown when the microphone is refused or a reply fails, is a plain red paragraph (`src/components/voice-line.tsx:326`) with no `role="alert"`, so screen-reader users are never told the call stopped.

**Acceptance criteria**

- [ ] An exported `Notice` renders its text in a `<p role="alert">` with the `text-sm text-destructive` classes
- [ ] The `<p className="text-sm text-destructive">{notice}</p>` at `voice-line.tsx:326` becomes `<Notice text={notice} />`, and the idle `VoiceLine` render still has no `role="alert"`
- [ ] The existing `VoiceLine` idle test still passes

**Constraints**

- Changes only `src/components/voice-line.tsx` and `src/components/voice-line.test.tsx`.
- No new dependency. No behavior change beyond the role.

**Related code and docs**

- `src/components/voice-line.test.tsx:149-162`: the idle render test
- `src/components/file-upload.tsx:64-68`: the `role="alert"` pattern

**Test**

`src/components/voice-line.test.tsx`: `<Notice text="The microphone is off." />` renders `/<p role="alert"[^>]*text-destructive[^>]*>The microphone is off\.<\/p>/`, and the idle `VoiceLine` contains no `role="alert"`.
