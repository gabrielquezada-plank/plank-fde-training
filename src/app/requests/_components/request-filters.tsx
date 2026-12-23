import Link from "next/link";

import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  MAX_SEARCH_LENGTH,
  parseRequestFilters,
  requestsHref,
  type RequestFilters as Filters,
  type SearchParams,
} from "@/lib/request-filters";
import { STATUS_LABELS, STATUSES } from "@/lib/request-model";
import { TEAM_LABELS, TEAMS } from "@/lib/requests";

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

/**
 * A keyword search over titles and details. A plain GET form, so it works
 * without JavaScript; hidden fields keep the filters and sort.
 */
function SearchForm({ filters }: { filters: Filters }) {
  const keep = (["team", "status", "sort", "dir"] as const).filter(
    (name) => filters[name],
  );
  return (
    <form
      action="/requests"
      role="search"
      className="flex flex-wrap items-center gap-2"
    >
      <label
        htmlFor="request-search"
        className="w-14 text-sm text-muted-foreground"
      >
        Search
      </label>
      <Input
        id="request-search"
        type="search"
        name="q"
        defaultValue={filters.q ?? ""}
        maxLength={MAX_SEARCH_LENGTH}
        placeholder="Title or details"
        className="h-8 max-w-xs"
      />
      {keep.map((name) => (
        <input key={name} type="hidden" name={name} value={filters[name]} />
      ))}
      <Button type="submit" size="sm" variant="outline">
        Search
      </Button>
      {filters.q && (
        <Link
          href={requestsHref({ ...filters, q: undefined })}
          className={buttonVariants({ size: "sm", variant: "ghost" })}
        >
          Clear
        </Link>
      )}
    </form>
  );
}

/**
 * A search box and links that narrow /requests by team and by status, each
 * with "All". Every link keeps the search and the sort.
 */
export async function RequestFilters({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const filters = parseRequestFilters(await searchParams);

  return (
    <div className="flex flex-col gap-3">
      <SearchForm filters={filters} />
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
    </div>
  );
}
