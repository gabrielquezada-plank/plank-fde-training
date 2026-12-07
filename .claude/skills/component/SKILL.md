---
name: component
description: Create a shared component in src/components/ built from the shadcn primitives, with a Vitest test beside it. Use when the user runs /component <Name> or asks for a new shared component.
argument-hint: <Name> [what it shows]
---

# Component

Arguments: `$ARGUMENTS` (empty means none were given).

The first word is the component name, in PascalCase, such as `PageHeader`; the
rest describes what it shows. If there is no name, or it is not PascalCase
letters and digits only, ask for one before anything else. If there is nothing
after the name, ask what it should render before writing files.

Create the shared component `$0`.

## Match the existing pattern

Read these two files first and match their style, imports and test shape:

- `src/components/site-header.tsx`
- `src/components/site-header.test.tsx`

## Files

Take the kebab-case form of `$0` (`PageHeader` becomes `page-header`) and write:

1. `src/components/<kebab-name>.tsx`, which exports `function $0()` by name
   (no default export).
2. `src/components/<kebab-name>.test.tsx`, beside it.

Do not add or edit a barrel file (`index.ts`). This project imports each
component by its own path, such as `@/components/<kebab-name>`.

## The component

- Build it from the shadcn primitives in `src/components/ui/`, imported through
  `@/components/ui/...`. If it needs a primitive that is not there, add it with
  `pnpm dlx shadcn@latest add <name>`; never write files in `src/components/ui/`
  by hand.
- Keep it a Server Component: no `"use client"` unless it needs state, effects,
  event handlers or browser APIs. Keep it synchronous, because Vitest cannot
  unit-test `async` Server Components.
- Take data as props. Do not read `process.env`. A Server Component that needs
  the environment or commit imports them from `@/lib/config`, as
  `site-footer.tsx` does. A Client Component imports neither `@/lib/config`
  nor `@/lib/env` (`config.ts` reads `env.ts`); it takes those values as props.
- Use `next/link` for links inside the app and Tailwind classes for layout.

## The test

- Render with `renderToStaticMarkup` from `react-dom/server` and assert on the
  markup with `toContain`, as `site-header.test.tsx` does.
- Assert the text and links a user depends on, not class names.
- If the component is a Client Component that needs events or state in its
  test, stop and tell the user: that needs jsdom and a DOM testing library,
  which this project does not have yet.

## Finish

Run `pnpm test`, then `pnpm check`, and fix anything that fails. Report the two
file paths and where the component could be used.
