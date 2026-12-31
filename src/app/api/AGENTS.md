# API routes

- A route is a folder, `src/app/api/<name>/`, holding `route.ts`, `types.ts` and `route.test.ts`. `/api-route` scaffolds all three. `health` predates this and has only `route.ts`. `inngest` is the Inngest SDK's own handler (`serve` from `inngest/next`), so it has `route.ts` and `route.test.ts` but no `types.ts`: the SDK defines what it accepts. `webhooks/slack` has none either, for the same reason: `src/lib/bot.ts` hands its requests to the Chat SDK.
- `types.ts` is the contract: a Zod schema per method's request and response, with the inferred type exported under the same name. Reuse a schema from `src/lib` rather than copying it.
- `route.ts` exports only handlers, plus route segment config such as `maxDuration` when a route needs it. They parse input, call `src/lib`, and return the result; any logic belongs in `src/lib`.
- Every handler starts with `const user = await authorized(request, role)` (`src/lib/auth.ts`) and returns it when it is a `Response`: 401 without a caller, 403 below the role. A route open to anyone, or one that checks a signature instead, goes on the public list in `src/lib/auth.test.ts`, which fails otherwise.
- Status codes: 200 for a read, 201 for a create, 202 with an address to follow when a job does the work, 400 with `{ issues }` for invalid input or a body that is not JSON, 404 for a missing resource, 409 for a conflict.
- A test about anything else signs in with `signedIn()` from `src/lib/fixtures/signed-in.ts`.
- `route.test.ts` calls the handlers with a `Request`, one test per method plus one with invalid input, and parses every response body through its schema.
