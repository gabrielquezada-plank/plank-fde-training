import { z } from "zod";

import { customer } from "@/lib/customer";
import { STATUSES } from "@/lib/request-model";

const TEAMS = customer.teams.map((t) => t.id) as [string, ...string[]];

export const SORT_COLUMNS = [
  "title",
  "team",
  "priority",
  "status",
  "created",
] as const;
export type SortColumn = (typeof SORT_COLUMNS)[number];
export type SortDirection = "asc" | "desc";

/** The direction a column sorts in when first clicked. */
export const DEFAULT_DIRECTION: Record<SortColumn, SortDirection> = {
  title: "asc",
  team: "asc",
  priority: "desc",
  status: "asc",
  created: "desc",
};

/** The longest search a person can type. */
export const MAX_SEARCH_LENGTH = 100;

/**
 * The /requests query string: team and status filters, a keyword search, and
 * a sort. An unknown, repeated or missing value parses to undefined, so a bad
 * link shows the default list (newest first, unfiltered) instead of an error.
 */
export const RequestFilters = z.object({
  team: z.enum(TEAMS).optional().catch(undefined),
  status: z.enum(STATUSES).optional().catch(undefined),
  q: z
    .string()
    .trim()
    .min(1)
    .max(MAX_SEARCH_LENGTH)
    .optional()
    .catch(undefined),
  sort: z.enum(SORT_COLUMNS).optional().catch(undefined),
  dir: z.enum(["asc", "desc"]).optional().catch(undefined),
});
export type RequestFilters = z.infer<typeof RequestFilters>;

/** What a page receives as `searchParams`, once awaited. */
export type SearchParams = Record<string, string | string[] | undefined>;

/** Reads the filters, search and sort from a page's search params. */
export function parseRequestFilters(params: SearchParams): RequestFilters {
  return RequestFilters.parse(params);
}

/** The sort in effect: the chosen one, or newest first. */
export function sortOf({ sort, dir }: RequestFilters): {
  column: SortColumn;
  dir: SortDirection;
} {
  if (!sort) return { column: "created", dir: "desc" };
  return { column: sort, dir: dir ?? DEFAULT_DIRECTION[sort] };
}

/**
 * The /requests address for a set of filters, leaving out unset ones and the
 * default sort, so the plain list keeps the plain address.
 */
export function requestsHref(filters: RequestFilters): string {
  const query = new URLSearchParams();
  if (filters.team) query.set("team", filters.team);
  if (filters.status) query.set("status", filters.status);
  if (filters.q) query.set("q", filters.q);
  const { column, dir } = sortOf(filters);
  if (filters.sort && !(column === "created" && dir === "desc")) {
    query.set("sort", column);
    query.set("dir", dir);
  }
  const search = query.toString();
  return search ? `/requests?${search}` : "/requests";
}

/** The address for a column header: sort by it, or reverse it if active. */
export function sortHref(filters: RequestFilters, column: SortColumn): string {
  const current = sortOf(filters);
  const dir =
    current.column === column
      ? current.dir === "asc"
        ? "desc"
        : "asc"
      : DEFAULT_DIRECTION[column];
  return requestsHref({ ...filters, sort: column, dir });
}
