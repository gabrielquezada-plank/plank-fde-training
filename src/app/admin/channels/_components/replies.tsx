import { timeOf } from "@/app/admin/inbox/_components/inbox-table";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requireUser } from "@/lib/auth";
import { CHANNEL_LABELS } from "@/lib/channel-model";
import { listOutbound, type Outbound, type Status } from "@/lib/outbound";

const STATUS: Record<Status, { label: string; variant: BadgeVariant }> = {
  queued: { label: "Waiting to send", variant: "outline" },
  accepted: { label: "Accepted by Twilio", variant: "outline" },
  sent: { label: "Sent", variant: "secondary" },
  delivered: { label: "Delivered", variant: "secondary" },
  read: { label: "Read", variant: "secondary" },
  undelivered: { label: "Not delivered", variant: "destructive" },
  failed: { label: "Failed", variant: "destructive" },
};
type BadgeVariant = "outline" | "secondary" | "destructive";

/** Only admins: these are other people's conversations. */
export async function Replies() {
  await requireUser("admin");
  return <ReplyTable replies={await listOutbound()} />;
}

export function ReplyTable({ replies }: { replies: Outbound[] }) {
  if (replies.length === 0) {
    return <p className="text-sm text-muted-foreground">No replies yet.</p>;
  }
  return (
    <div className="rounded-xl border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="px-3">To</TableHead>
            <TableHead className="px-3">Reply</TableHead>
            <TableHead className="px-3">What happened</TableHead>
            <TableHead className="px-3">Written</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {replies.map((reply) => (
            <TableRow key={reply.id} className="align-top">
              <TableCell className="px-3 py-2.5">
                {CHANNEL_LABELS[reply.channel]}
                <br />
                <span className="text-muted-foreground tabular-nums">
                  …{reply.address.slice(-4)}
                </span>
              </TableCell>
              <TableCell className="max-w-md px-3 py-2.5 whitespace-normal">
                {reply.body || <span className="text-muted-foreground">—</span>}
              </TableCell>
              <TableCell className="max-w-56 px-3 py-2.5 whitespace-normal">
                <Badge variant={STATUS[reply.status].variant}>
                  {STATUS[reply.status].label}
                </Badge>
                {reply.error && (
                  <p className="mt-1 text-muted-foreground">{reply.error}</p>
                )}
              </TableCell>
              <TableCell className="px-3 py-2.5 text-muted-foreground tabular-nums">
                {timeOf(reply.createdAt.toISOString())}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
