import Link from "next/link";

import { RequestTable } from "@/components/request-table";
import { buttonVariants } from "@/components/ui/button";
import {
  parseRequestFilters,
  sortHref,
  sortOf,
  SORT_COLUMNS,
  type SearchParams,
} from "@/lib/request-filters";
import { listRequests } from "@/lib/requests";
import { requireUser } from "@/lib/auth";
import { permits } from "@/lib/roles";

/**
 * Every request that matches the team, status and search in the query, in
 * the chosen order (newest first by default). listRequests runs at request
 * time, and the database does the filtering, searching and sorting.
 */
export async function RequestList({
  searchParams = Promise.resolve({}),
}: {
  searchParams?: Promise<SearchParams>;
} = {}) {
  const { role } = await requireUser("viewer");
  const filters = parseRequestFilters(await searchParams);
  const requests = await listRequests(filters);
  const narrowed = Boolean(filters.team || filters.status || filters.q);

  if (requests.length === 0 && narrowed) {
    return (
      <div className="flex flex-col items-center gap-1 rounded-xl border border-dashed px-6 py-10 text-center">
        <p className="font-medium">No matching requests</p>
        <p className="text-sm text-muted-foreground">
          {filters.q
            ? `No request matches “${filters.q}” with these filters.`
            : "No request has this team and status."}
        </p>
        <Link
          href="/requests"
          className={buttonVariants({ variant: "outline", className: "mt-3" })}
        >
          Show all requests
        </Link>
      </div>
    );
  }

  if (requests.length === 0) {
    return (
      <div className="flex flex-col items-center gap-1 rounded-xl border border-dashed px-6 py-10 text-center">
        <p className="font-medium">No requests yet</p>
        <p className="text-sm text-muted-foreground">
          When someone files a request, it shows up here.
        </p>
        {permits(role, "agent") && (
          <Link
            href="/requests/new"
            className={buttonVariants({
              variant: "outline",
              className: "mt-3",
            })}
          >
            File the first request
          </Link>
        )}
      </div>
    );
  }

  const { column, dir } = sortOf(filters);
  return (
    <RequestTable
      requests={requests}
      sort={{
        column,
        dir,
        hrefs: Object.fromEntries(
          SORT_COLUMNS.map((c) => [c, sortHref(filters, c)]),
        ) as Record<(typeof SORT_COLUMNS)[number], string>,
      }}
    />
  );
}
