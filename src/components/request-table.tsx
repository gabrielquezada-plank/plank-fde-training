import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  PRIORITY_LABELS,
  STATUS_LABELS,
  TEAM_LABELS,
  type WorkRequest,
} from "@/lib/requests";

/** Badge variant for each priority and status, shared with the detail page. */
export const priorityBadge = {
  low: "outline",
  normal: "secondary",
  high: "destructive",
} as const satisfies Record<WorkRequest["priority"], string>;

export const statusBadge = {
  open: "default",
  in_progress: "secondary",
  done: "outline",
} as const satisfies Record<WorkRequest["status"], string>;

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
