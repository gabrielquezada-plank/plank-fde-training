import { Badge } from "@/components/ui/badge";
import {
  PRIORITY_LABELS,
  STATUS_LABELS,
  type WorkRequest,
} from "@/lib/request-model";

const priorityVariant = {
  low: "outline",
  normal: "secondary",
  high: "destructive",
} as const satisfies Record<WorkRequest["priority"], string>;

const statusVariant = {
  open: "default",
  in_progress: "secondary",
  done: "outline",
} as const satisfies Record<WorkRequest["status"], string>;

export function PriorityBadge({
  priority,
}: {
  priority: WorkRequest["priority"];
}) {
  return (
    <Badge variant={priorityVariant[priority]}>
      {PRIORITY_LABELS[priority]}
    </Badge>
  );
}

export function StatusBadge({ status }: { status: WorkRequest["status"] }) {
  return <Badge variant={statusVariant[status]}>{STATUS_LABELS[status]}</Badge>;
}
