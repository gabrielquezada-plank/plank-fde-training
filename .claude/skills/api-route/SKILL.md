---
name: api-route
description: Create an API route in src/app/api/<name>/ with Zod schemas, one handler per HTTP method and a Vitest test per method. Use when the user runs /api-route <name> [methods] or asks for a new API endpoint.
argument-hint: <name> [GET|POST|PUT|PATCH|DELETE ...]
---

# API route

Arguments: `$ARGUMENTS` (empty means none were given).

The first word names the route; the remaining words are the HTTP methods to
support, such as `/api-route echo POST`. With no methods given, use `GET`.

The route name goes into file paths and URLs, so it must be lowercase letters,
digits and dashes only (`^[a-z0-9-]+$`). If it is missing or anything else,
stop and ask for a valid name. If what the route should do is unclear from the
name and the conversation, ask before writing.

Create the API route `/api/$0`.

Read `src/app/api/health/route.ts` first and match its style. Read
`src/lib/config.ts` and `src/lib/env.ts` before importing from them, and use
only what they export. Read
`node_modules/next/dist/docs/app/api-reference/file-conventions/route.md` if a
handler needs more than the request body or query string.

## Setup

If `zod` is not in `package.json`, run `pnpm add zod` first.

## Files

Write these three files in `src/app/api/$0/`, and nothing else:

### `types.ts`

- A Zod schema for each method's request and one for its response, named
  after the method: `PostRequest` and `PostResponse` for `POST`.
- Export the inferred type beside each schema with the same name:
  `export type PostRequest = z.infer<typeof PostRequest>`.
- Make the request schemas strict about required fields and types; they are
  the route's whole input validation.

### `route.ts`

- Export one function per method, named in capitals (`GET`, `POST`), taking
  `request: Request`. Keep schemas and helpers in `types.ts`, so `route.ts`
  exports only handlers.
- Start each handler with the caller's role, before reading the body:
  `const user = await authorized(request, "agent");` then
  `if (user instanceof Response) return user;` (`@/lib/auth`): `viewer` to read,
  `agent` to change something, `admin` to delete or configure.
- Read input from the JSON body for `POST`, `PUT` and `PATCH`, and from the
  query string (`new URL(request.url).searchParams`) for `GET` and `DELETE`.
- Validate with `schema.safeParse(input)`. On failure answer
  `Response.json({ issues: result.error.issues }, { status: 400 })`. A body that
  is not valid JSON is bad input too: answer 400 rather than throw.
- Answer 404 when the resource asked for does not exist and 409 when the
  request conflicts with the current state. A route with no stored resource,
  such as an echo route, has neither case.
- Build the success body as the response type and return it with
  `Response.json(body)`.
- Never read `process.env`. Import config from `@/lib/config` or values from
  `@/lib/env`.

### `route.test.ts`

- Import the handlers from `@/app/api/$0/route` and call them with a
  `new Request("http://localhost/api/$0", ...)`; no server is needed.
- Sign the tests in with
  `vi.mock("@/lib/auth", async () => (await import("@/lib/fixtures/signed-in")).signedIn())`.
- One test per method: send valid input, assert the status is 200 and parse the
  body with the response schema from `types.ts`. If a method needs existing
  data, such as a record to update, create it in the test first.
- If the route has 404 or 409 cases, add a test for each.
- One more test with invalid input: assert the status is 400 and that the body
  has a non-empty `issues` array.

## Finish

Run `pnpm test`, then `pnpm check`, and fix anything that fails. Report the
three files, the methods, and an example `curl` for each method.
