// What a deployment does, in levels: the product's defaults
// (content/defaults.json), a customer's overrides (the settings in its file
// under content/customers/), then the environment (ROUTES). resolve holds the
// order in one place; customer.ts reads the files and calls it at start.
// User preferences, a fourth level, aren't built: users have a role, no settings.

import { z } from "zod";

/** The jobs WorkBot gives a model. Every call site names one. */
export const TASKS = [
  "chat",
  "generate",
  "research",
  "summarize",
  "extract",
  "triage",
  "read",
  "judge",
  "analyze",
] as const;
export type Task = (typeof TASKS)[number];

/** The providers behind the AI SDK, and the sizes each one offers. */
export const PROVIDER_NAMES = ["anthropic"] as const;
export type ProviderName = (typeof PROVIDER_NAMES)[number];
export const SIZES = ["small", "large"] as const;
export type Size = (typeof SIZES)[number];

/** A provider and a size, such as anthropic/small. */
export type Route = `${ProviderName}/${Size}`;

/** Every route there is. */
export const allRoutes = PROVIDER_NAMES.flatMap((provider) =>
  SIZES.map((size): Route => `${provider}/${size}`),
) as [Route, ...Route[]];

/** A task's routes, in order: each answers when the one before it fails. */
const Routes = z
  .array(
    z.enum(allRoutes, {
      error: (issue) =>
        `"${String(issue.input)}" is no route; the routes are ${allRoutes.join(", ")}.`,
    }),
  )
  .min(1);

const Task = z.enum(TASKS, {
  error: (issue) =>
    `"${String(issue.input)}" is no task; the tasks are ${TASKS.join(", ")}.`,
});

const Days = z.number().int().min(1);

/** How many days each kind of row is kept; src/inngest/retention.ts deletes. */
const RetentionDays = z.strictObject({
  /** One row per model call. */
  traces: Days,
  /** The cache's reads and the ticket sync's log. */
  measurements: Days,
  /** An uploaded document's file, from the end of its run. */
  documentFiles: Days,
  /** An uploaded spreadsheet, the whole row, from its upload. */
  sheets: Days,
  /** The server's copy of a conversation, from its last message. */
  conversations: Days,
  /** A phone or Slack account that wrote, from its last message. */
  senders: Days,
  /** What phones sent, and the replies to them. */
  messages: Days,
  /** A run that gave up, from when it did. */
  deadLetters: Days,
  events: Days,
});

/** What the product starts from; a customer's file may override each field. */
export const Settings = z.strictObject({
  routes: z.record(Task, Routes),
  /** How long a cached web page is kept before it is fetched again. */
  pageAgeMinutes: z.number().int().positive(),
  retentionDays: RetentionDays,
});
export type Settings = z.infer<typeof Settings>;

/** What a customer may override, field by field; every field is optional. */
export const Overrides = z.strictObject({
  routes: z
    .partialRecord(Task, Routes, {
      // A partial record reports an unknown key as unrecognized_keys at run
      // time, though its issue type doesn't list it.
      error: (issue) => {
        const { keys } = issue as { keys?: string[] };
        return keys
          ? `${keys.map((key) => `"${key}"`).join(", ")} is no task; the tasks are ${TASKS.join(", ")}.`
          : undefined;
      },
    })
    .optional(),
  pageAgeMinutes: z.number().int().positive().optional(),
  retentionDays: RetentionDays.partial().optional(),
});
export type Overrides = z.infer<typeof Overrides>;

/**
 * ROUTES as task=route pairs. A pair that names no task or no route, or a
 * task named twice, throws with the lists of both rather than being skipped.
 */
function parseRoutes(raw: string | undefined): [Task, Route][] {
  const pairs: [Task, Route][] = [];
  for (const pair of (raw ?? "").split(",")) {
    if (!pair.trim()) continue;
    const [task, route, ...rest] = pair.trim().split("=");
    if (
      rest.length > 0 ||
      !(TASKS as readonly string[]).includes(task) ||
      !(allRoutes as string[]).includes(route) ||
      pairs.some(([seen]) => seen === task)
    ) {
      throw new Error(
        `ROUTES has "${pair.trim()}". Each pair is task=route, once per task. Tasks: ${TASKS.join(", ")}. Routes: ${allRoutes.join(", ")}.`,
      );
    }
    pairs.push([task as Task, route as Route]);
  }
  return pairs;
}

/**
 * The settings a deployment runs on. A customer's value replaces the
 * default's, field by field (a task's routes as a whole, a retention window
 * on its own); then a route from
 * ROUTES goes first among the routes its task tries.
 */
export function resolve(
  defaults: Settings,
  overrides: Overrides | undefined,
  env: { ROUTES?: string },
): Settings {
  const routes = { ...defaults.routes, ...overrides?.routes };
  for (const [task, route] of parseRoutes(env.ROUTES)) {
    routes[task] = [route, ...routes[task].filter((r) => r !== route)];
  }
  const retentionDays = {
    ...defaults.retentionDays,
    ...overrides?.retentionDays,
  };
  return { ...defaults, ...overrides, routes, retentionDays };
}
