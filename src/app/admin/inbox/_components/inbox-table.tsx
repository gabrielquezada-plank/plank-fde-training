import Link from "next/link";

import { AutoRefresh } from "@/app/admin/inbox/_components/auto-refresh";
import { ReviewButtons } from "@/app/admin/inbox/_components/review-buttons";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { Kind } from "@/lib/document-model";
import { type InboxItem, type InboxStatus, listInbox } from "@/lib/inbox";
import { requireUser } from "@/lib/auth";
import { permits } from "@/lib/roles";

const KIND_LABELS: Record<Kind, string> = {
  invoice: "Invoice",
  email: "Email",
  letter: "Letter",
  job: "Job posting",
  contract: "Contract",
};

const STATUS_LABELS: Record<InboxStatus, string> = {
  received: "Received",
  extracted: "Extracted",
  awaiting_review: "Needs review",
  stored: "Filed",
  rejected: "Rejected",
  expired: "Expired",
  failed: "Failed",
};

/** A run is still working on these; the page refreshes until it's done. */
const RUNNING = new Set<InboxStatus>(["received", "extracted"]);

/** HH:MM in UTC, as the server and the reminders' schedule count time. */
export const timeOf = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(new Date(iso));

function Status({ item, reviews }: { item: InboxItem; reviews: boolean }) {
  const label = STATUS_LABELS[item.status];
  if (item.status === "awaiting_review") {
    return (
      <span className="inline-flex flex-wrap items-center gap-3">
        <span>{label}</span>
        {reviews && <ReviewButtons id={item.id} name={item.name} />}
      </span>
    );
  }
  if (item.status === "failed") {
    return (
      <span className="flex flex-col gap-1">
        <Badge variant="destructive">{label}</Badge>
        {item.error && (
          <span className="text-xs whitespace-normal text-muted-foreground">
            {item.error}
          </span>
        )}
      </span>
    );
  }
  return (
    <Badge variant={item.status === "stored" ? "default" : "secondary"}>
      {label}
    </Badge>
  );
}

/** The documents in the inbox, newest first, each at its run's step. */
export async function InboxTable() {
  const { role } = await requireUser("viewer");
  const reviews = permits(role, "agent");
  const items = await listInbox();
  if (items.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No documents yet. Upload a batch to start.
      </p>
    );
  }
  return (
    <div className="rounded-xl border">
      {items.some((item) => RUNNING.has(item.status)) && <AutoRefresh />}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="px-3">Document</TableHead>
            <TableHead className="px-3">Kind</TableHead>
            <TableHead className="px-3">Status</TableHead>
            <TableHead className="px-3">To check</TableHead>
            <TableHead className="px-3 text-right">Updated</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item) => (
            <TableRow key={item.id}>
              <TableCell className="px-3 py-3">
                {item.requestId ? (
                  <Link
                    href={`/requests/${item.requestId}`}
                    className="underline underline-offset-4"
                  >
                    {item.name}
                  </Link>
                ) : (
                  item.name
                )}
              </TableCell>
              <TableCell className="px-3 py-3">
                {item.kind ? KIND_LABELS[item.kind] : "—"}
              </TableCell>
              <TableCell className="px-3 py-3">
                <Status item={item} reviews={reviews} />
              </TableCell>
              <TableCell className="px-3 py-3 text-muted-foreground">
                {item.status === "awaiting_review" && item.review?.length
                  ? item.review.join(", ")
                  : "—"}
              </TableCell>
              <TableCell className="px-3 py-3 text-right text-muted-foreground tabular-nums">
                <time dateTime={item.updatedAt}>{timeOf(item.updatedAt)}</time>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
