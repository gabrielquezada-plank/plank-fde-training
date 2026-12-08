import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import {
  parseRequestFilters,
  requestsHref,
  type RequestFilters as Filters,
  type SearchParams,
} from "@/lib/request-filters";
import {
  STATUS_LABELS,
  STATUSES,
  TEAM_LABELS,
  TEAMS,
} from "@/lib/request-model";

type Option<K extends keyof Filters> = {
  label: string;
  value: Filters[K];
};

/** One row of filter links; the active one is highlighted. */
function FilterRow<K extends keyof Filters>({
  name,
  label,
  options,
  filters,
}: {
  name: K;
  label: string;
  options: Option<K>[];
  filters: Filters;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-14 text-sm text-muted-foreground">{label}</span>
      <ul aria-label={label} className="flex flex-wrap gap-2">
        {options.map(({ label, value }) => {
          const active = filters[name] === value;
          return (
            <li key={label}>
              <Link
                href={requestsHref({ ...filters, [name]: value })}
                aria-current={active ? "page" : undefined}
                className={buttonVariants({
                  size: "sm",
                  variant: active ? "default" : "outline",
                })}
              >
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Links that narrow /requests by team and by status, each with "All". */
export async function RequestFilters({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const filters = parseRequestFilters(await searchParams);

  return (
    <nav aria-label="Filter requests" className="flex flex-col gap-3">
      <FilterRow
        name="team"
        label="Team"
        filters={filters}
        options={[
          { label: "All", value: undefined },
          ...TEAMS.map((team) => ({ label: TEAM_LABELS[team], value: team })),
        ]}
      />
      <FilterRow
        name="status"
        label="Status"
        filters={filters}
        options={[
          { label: "All", value: undefined },
          ...STATUSES.map((status) => ({
            label: STATUS_LABELS[status],
            value: status,
          })),
        ]}
      />
    </nav>
  );
}
