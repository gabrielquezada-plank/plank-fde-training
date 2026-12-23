import { cn } from "cn";
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import {
  PriorityBadge,
  StatusBadge,
  TeamBadge,
} from "@/components/request-badges";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { customer } from "@/lib/customer";
import type { SortColumn, SortDirection } from "@/lib/request-filters";
import type { WorkRequest } from "@/lib/request-model";

/** The current sort and the address each column header links to. */
export type TableSort = {
  column: SortColumn;
  dir: SortDirection;
  hrefs: Record<SortColumn, string>;
};

/**
 * A column header. With a sort, it links to sorting by this column (or
 * reversing it), shows an arrow and sets aria-sort on the active one.
 */
function Header({
  column,
  label,
  sort,
  className,
}: {
  column: SortColumn;
  label: string;
  sort?: TableSort;
  className?: string;
}) {
  const head = cn(
    "h-11 px-3 text-xs font-semibold tracking-wide text-muted-foreground uppercase",
    className,
  );
  if (!sort) return <TableHead className={head}>{label}</TableHead>;
  const active = sort.column === column;
  const Arrow = sort.dir === "asc" ? ArrowUpIcon : ArrowDownIcon;
  return (
    <TableHead
      className={head}
      aria-sort={
        active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined
      }
    >
      <Link
        href={sort.hrefs[column]}
        className="inline-flex items-center gap-1 underline-offset-4 hover:underline"
      >
        {label}
        {active && <Arrow aria-hidden className="size-3.5" />}
      </Link>
    </TableHead>
  );
}

const dateFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

/**
 * A table of requests with title, team, and priority and status badges. With
 * a sort, the headers sort the list and a Created column is added.
 */
export function RequestTable({
  requests,
  sort,
  actions,
}: {
  requests: WorkRequest[];
  sort?: TableSort;
  /** A last column of buttons for each request, such as the console's Delete. */
  actions?: (request: WorkRequest) => ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
      <Table>
        <TableHeader className="bg-muted/50">
          <TableRow className="hover:bg-transparent">
            <Header column="title" label="Request" sort={sort} />
            <Header column="team" label="Team" sort={sort} className="w-45" />
            <Header
              column="priority"
              label="Priority"
              sort={sort}
              className="w-39"
            />
            <Header
              column="status"
              label="Status"
              sort={sort}
              className="w-30"
            />
            {sort && (
              <Header
                column="created"
                label="Created"
                sort={sort}
                className="w-32"
              />
            )}
            {actions && (
              <TableHead className="w-24">
                <span className="sr-only">Actions</span>
              </TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {requests.map((request) => (
            <TableRow key={request.id} className="h-13">
              <TableCell>
                <Link
                  href={`/requests/${request.id}`}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {request.title}
                </Link>
              </TableCell>
              <TableCell>
                <TeamBadge team={request.team} teams={customer.teams} />
              </TableCell>
              <TableCell>
                <PriorityBadge priority={request.priority} />
              </TableCell>
              <TableCell>
                <StatusBadge status={request.status} />
              </TableCell>
              {sort && (
                <TableCell className="text-muted-foreground">
                  <time dateTime={request.createdAt}>
                    {dateFormat.format(new Date(request.createdAt))}
                  </time>
                </TableCell>
              )}
              {actions && (
                <TableCell className="text-right">{actions(request)}</TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
