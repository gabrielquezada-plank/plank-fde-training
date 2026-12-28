import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { lastSync, listTickets, type StoredTicket } from "@/lib/tickets";
import { ticketRef } from "@/lib/unified";
import { requireUser } from "@/lib/auth";

/** A day and time in UTC, such as 22 Dec 2026, 16:39. */
const when = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(new Date(iso));

const head = "px-3";

/** A ticket's team, and the rule that set it when one did. */
function Applied({
  team,
  applied,
}: {
  team: string | null;
  applied: StoredTicket["applied"];
}) {
  if (!team) return <>—</>;
  const rule = applied.find((change) => change.field === "team")?.rule;
  return (
    <span>
      {team}
      {rule && (
        <span className="block text-xs text-muted-foreground">{rule}</span>
      )}
    </span>
  );
}

/** The local copy of the tickets, and when it was last pulled. */
export async function Tickets() {
  await requireUser("viewer");
  const [tickets, sync] = await Promise.all([listTickets(), lastSync()]);
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {sync
          ? `Last pulled ${when(sync.pulledAt)} UTC: ${sync.count} changed ${
              sync.since ? `since ${when(sync.since)} UTC` : "in the first pull"
            }.`
          : "Never pulled."}
      </p>
      {tickets.length === 0 ? (
        <p className="text-sm text-muted-foreground">No tickets in the copy.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className={head}>Ticket</TableHead>
              <TableHead className={head}>State</TableHead>
              <TableHead className={head}>Assignee</TableHead>
              <TableHead className={head}>Labels</TableHead>
              <TableHead className={head}>Team (rule)</TableHead>
              <TableHead className={head}>Changed (UTC)</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tickets.map((ticket) => (
              <TableRow key={ticket.id}>
                <TableCell className={`${head} whitespace-normal`}>
                  <a
                    href={ticket.link}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {ticketRef(ticket)} {ticket.title}
                  </a>
                </TableCell>
                <TableCell className={head}>
                  <Badge
                    variant={ticket.state === "open" ? "default" : "secondary"}
                  >
                    {ticket.state}
                  </Badge>
                </TableCell>
                <TableCell className={head}>{ticket.assignee ?? "—"}</TableCell>
                <TableCell className={head}>
                  <div className="flex flex-wrap gap-1">
                    {ticket.labels.map((label) => (
                      <Badge key={label} variant="outline">
                        {label}
                      </Badge>
                    ))}
                  </div>
                </TableCell>
                <TableCell className={head}>
                  <Applied team={ticket.team} applied={ticket.applied} />
                </TableCell>
                <TableCell className={head}>{when(ticket.updatedAt)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
