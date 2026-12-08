import { io } from "next/cache";
import { z } from "zod";

export const TEAMS = ["operations", "support", "finance"] as const;
export const PRIORITIES = ["low", "normal", "high"] as const;
export const STATUSES = ["open", "in_progress", "done"] as const;

/** How each stored value reads on screen. */
export const TEAM_LABELS: Record<(typeof TEAMS)[number], string> = {
  operations: "Operations",
  support: "Support",
  finance: "Finance",
};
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
export const RequestInput = z.object({
  title: z.string().trim().min(1, "Enter a title."),
  details: z.string().trim().min(1, "Add some details."),
  team: z.enum(TEAMS, "Choose a team."),
  priority: z.enum(PRIORITIES, "Choose a priority.").default("normal"),
});
export type RequestInput = z.input<typeof RequestInput>;

/** A request's status; the status buttons submit one of these. */
export const RequestStatus = z.enum(STATUSES, "Choose a valid status.");
export type RequestStatus = z.infer<typeof RequestStatus>;

/** A stored request: the input plus what WorkBot fills in. */
export const WorkRequest = RequestInput.extend({
  id: z.uuid(),
  status: RequestStatus,
  createdAt: z.iso.datetime(),
});
export type WorkRequest = z.infer<typeof WorkRequest>;

// Next.js bundles each route on its own, so a module-level array would give
// every route its own list. globalThis holds one list per server process; it
// is lost on restart and not shared between instances.
const STORE = Symbol.for("workbot.requests");
type Store = typeof globalThis & { [STORE]?: WorkRequest[] };

function store(): WorkRequest[] {
  const g = globalThis as Store;
  g[STORE] ??= [];
  return g[STORE];
}

/** Validates the input, fills in the defaults and stores the request. */
export async function createRequest(input: RequestInput): Promise<WorkRequest> {
  const fields = RequestInput.parse(input);
  const request: WorkRequest = {
    ...fields,
    id: crypto.randomUUID(),
    status: "open",
    createdAt: new Date().toISOString(),
  };
  store().unshift(request);
  return request;
}

/** Every request, newest first. Runs at request time, never in the static shell. */
export async function listRequests(): Promise<WorkRequest[]> {
  await io();
  return [...store()];
}

/** Whether a request with this id is stored. Proxy calls it before rendering. */
export function hasRequest(id: string): boolean {
  return store().some((request) => request.id === id);
}

/** One request by id, or undefined when there is none. Runs at request time. */
export async function getRequest(id: string): Promise<WorkRequest | undefined> {
  await io();
  const request = store().find((r) => r.id === id);
  return request && { ...request };
}

/**
 * Sets a request's status. Returns the updated request, or undefined when no
 * request has that id. An invalid status throws.
 */
export async function setRequestStatus(
  id: string,
  status: RequestStatus,
): Promise<WorkRequest | undefined> {
  const next = RequestStatus.parse(status);
  const request = store().find((r) => r.id === id);
  if (!request) return undefined;
  request.status = next;
  return { ...request };
}
