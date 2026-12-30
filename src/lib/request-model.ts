// The request data model: constants, labels and schemas. It holds no database
// code and doesn't import the customer, so Client Components may import it.
// The teams come from the customer on the server: requests.ts builds the
// real schemas with requestModel, and the queries live there too.

import { z } from "zod";

/** A team's id, one of the customer's teams. */
export type Team = string;
export const PRIORITIES = ["low", "normal", "high"] as const;
export const STATUSES = ["open", "in_progress", "done"] as const;

/** How each stored value reads on screen. */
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

/** The longest title and details a request may have. */
export const MAX_TITLE_LENGTH = 120;
export const MAX_DETAILS_LENGTH = 5_000;

/**
 * What someone submits, with any team: a Client Component composes one. The
 * form parses FormData and the API parses JSON with requestModel's input,
 * which adds the team check, so both reject the same input the same way.
 */
export const RequestDraft = z.object({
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
  team: z.string("Choose a team.").trim().min(1, "Choose a team."),
  priority: z.enum(PRIORITIES, "Choose a priority.").default("normal"),
});
export type RequestInput = z.input<typeof RequestDraft>;

/**
 * The schemas for a customer's teams: their ids, their labels, and the input
 * whose team must be one of them. A draft names any team; this one checks it.
 */
export function requestModel(teams: readonly { id: string; label: string }[]) {
  const ids = teams.map((t) => t.id) as [string, ...string[]];
  return {
    TEAMS: ids,
    TEAM_LABELS: Object.fromEntries(
      teams.map((t) => [t.id, t.label]),
    ) as Record<Team, string>,
    RequestInput: RequestDraft.extend({ team: z.enum(ids, "Choose a team.") }),
  };
}

/** A request's status; the status buttons submit one of these. */
export const RequestStatus = z.enum(STATUSES, "Choose a valid status.");
export type RequestStatus = z.infer<typeof RequestStatus>;

/**
 * A stored request: the input plus what WorkBot fills in. createdAt accepts the
 * Date a database row holds or an ISO string, and is always an ISO string after
 * parsing, so rows and JSON parse the same way.
 */
export const WorkRequest = RequestDraft.extend({
  // A hand-off carries its conversation, past what a person may type.
  details: z.string(),
  id: z.uuid(),
  status: RequestStatus,
  createdAt: z
    .union([z.iso.datetime(), z.date()])
    .transform((value) =>
      typeof value === "string" ? value : value.toISOString(),
    ),
});
export type WorkRequest = z.output<typeof WorkRequest>;
