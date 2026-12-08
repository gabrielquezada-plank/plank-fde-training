import Link from "next/link";

import { PriorityBadge, StatusBadge } from "@/components/request-badges";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { TEAM_LABELS, type WorkRequest } from "@/lib/request-model";

/** A table of requests with title, team, and priority and status badges. */
export function RequestTable({ requests }: { requests: WorkRequest[] }) {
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
            <TableCell>
              <Link
                href={`/requests/${request.id}`}
                className="font-medium underline-offset-4 hover:underline"
              >
                {request.title}
              </Link>
            </TableCell>
            <TableCell>{TEAM_LABELS[request.team]}</TableCell>
            <TableCell>
              <PriorityBadge priority={request.priority} />
            </TableCell>
            <TableCell>
              <StatusBadge status={request.status} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
