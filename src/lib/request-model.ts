// The request data model: constants, labels and schemas. It holds no database
// code, so Client Components may import it. The queries live in requests.ts.

import { z } from "zod";

import { customer } from "@/lib/customer";

/** The configured teams' ids, the values a request's team takes. */
export const TEAMS = customer.teams.map((t) => t.id) as [string, ...string[]];
export type Team = string;
export const PRIORITIES = ["low", "normal", "high"] as const;
export const STATUSES = ["open", "in_progress", "done"] as const;

/** How each stored value reads on screen. */
export const TEAM_LABELS: Record<Team, string> = Object.fromEntries(
  customer.teams.map((t) => [t.id, t.label]),
);
export const PRIORITY_LABELS: Record<(typeof PRIORITIES)[number], string> = {
  low: "Low",
  normal: "Normal",
  high: "High",
};
export const STATUS_LABELS: Record<(typeof STATUSES)[number], string> = {
  open: "Open",
  in_progress: "In Progress",
  done: "Done",
};

/**
 * What someone submits: the form parses FormData with it and the API parses
 * JSON with it, so both reject the same input with the same messages.
 */
/** The longest title and details a request may have. */
export const MAX_TITLE_LENGTH = 120;
export const MAX_DETAILS_LENGTH = 5_000;

export const RequestInput = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Enter a title.")
    .max(
      MAX_TITLE_LENGTH,
      `Keep the title under ${MAX_TITLE_LENGTH} characters.`,
    ),
  details: z
    .string()
    .trim()
    .min(1, "Add some details.")
    .max(
      MAX_DETAILS_LENGTH,
      `Keep the details under ${MAX_DETAILS_LENGTH.toLocaleString("en-US")} characters.`,
    ),
  team: z.enum(TEAMS, "Choose a team."),
  priority: z.enum(PRIORITIES, "Choose a priority.").default("normal"),
});
export type RequestInput = z.input<typeof RequestInput>;

/** A request's status; the status buttons submit one of these. */
export const RequestStatus = z.enum(STATUSES, "Choose a valid status.");
export type RequestStatus = z.infer<typeof RequestStatus>;

/**
 * A stored request: the input plus what WorkBot fills in. createdAt accepts the
 * Date a database row holds or an ISO string, and is always an ISO string after
 * parsing, so rows and JSON parse the same way.
 */
export const WorkRequest = RequestInput.extend({
  id: z.uuid(),
  status: RequestStatus,
  createdAt: z
    .union([z.iso.datetime(), z.date()])
    .transform((value) =>
      typeof value === "string" ? value : value.toISOString(),
    ),
});
export type WorkRequest = z.output<typeof WorkRequest>;
