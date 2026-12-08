import { z } from "zod";

import { STATUSES, TEAMS, type WorkRequest } from "@/lib/request-model";

/**
 * The /requests query string. An unknown, repeated or missing value parses
 * to undefined, so a bad link shows the unfiltered list instead of an error.
 */
export const RequestFilters = z.object({
  team: z.enum(TEAMS).optional().catch(undefined),
  status: z.enum(STATUSES).optional().catch(undefined),
});
export type RequestFilters = z.infer<typeof RequestFilters>;

/** What a page receives as `searchParams`, once awaited. */
export type SearchParams = Record<string, string | string[] | undefined>;

/** Reads the team and status filters from a page's search params. */
export function parseRequestFilters(params: SearchParams): RequestFilters {
  return RequestFilters.parse(params);
}

/** Keeps the requests that match every filter that is set. */
export function filterRequests(
  requests: WorkRequest[],
  { team, status }: RequestFilters,
): WorkRequest[] {
  return requests.filter(
    (request) =>
      (!team || request.team === team) &&
      (!status || request.status === status),
  );
}

/** The /requests address for a set of filters, leaving out unset ones. */
export function requestsHref({ team, status }: RequestFilters): string {
  const query = new URLSearchParams();
  if (team) query.set("team", team);
  if (status) query.set("status", status);
  const search = query.toString();
  return search ? `/requests?${search}` : "/requests";
}
