import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  listRequests,
  PRIORITY_LABELS,
  STATUS_LABELS,
  TEAM_LABELS,
  type WorkRequest,
} from "@/lib/requests";

const priorityBadge = {
  low: "outline",
  normal: "secondary",
  high: "destructive",
} as const satisfies Record<WorkRequest["priority"], string>;

const statusBadge = {
  open: "default",
  in_progress: "secondary",
  done: "outline",
} as const satisfies Record<WorkRequest["status"], string>;

/** Every request, newest first. listRequests runs at request time. */
export async function RequestTable() {
  const requests = await listRequests();

  if (requests.length === 0) {
    return (
      <div className="flex flex-col items-center gap-1 rounded-xl border border-dashed px-6 py-10 text-center">
        <p className="font-medium">No requests yet</p>
        <p className="text-sm text-muted-foreground">
          When someone files a request, it shows up here.
        </p>
        <Link
          href="/requests/new"
          className={buttonVariants({ variant: "outline", className: "mt-3" })}
        >
          File the first request
        </Link>
      </div>
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Request</TableHead>
          <TableHead className="w-45">Team</TableHead>
          <TableHead className="w-39">Priority</TableHead>
          <TableHead className="w-30">Status</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {requests.map((request) => (
          <TableRow key={request.id}>
            <TableCell>{request.title}</TableCell>
            <TableCell>{TEAM_LABELS[request.team]}</TableCell>
            <TableCell>
              <Badge variant={priorityBadge[request.priority]}>
                {PRIORITY_LABELS[request.priority]}
              </Badge>
            </TableCell>
            <TableCell>
              <Badge variant={statusBadge[request.status]}>
                {STATUS_LABELS[request.status]}
              </Badge>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
