import { Dispatch } from "@/app/admin/jobs/_components/dispatch";
import { time } from "@/app/admin/jobs/_components/letters";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requireUser } from "@/lib/auth";
import { SOURCES } from "@/lib/dead-letters";
import {
  type DomainEvent,
  listEvents,
  type Position,
  positions,
} from "@/lib/events";

export async function Events() {
  await requireUser("admin");
  const [consumers, events] = await Promise.all([positions(), listEvents()]);
  return <EventTables consumers={consumers} events={events} />;
}

export function EventTables({
  consumers,
  events,
}: {
  consumers: Position[];
  events: DomainEvent[];
}) {
  return (
    <div className="grid gap-6">
      <Dispatch />
      <div className="rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="px-3">Consumer</TableHead>
              <TableHead className="px-3">Read up to</TableHead>
              <TableHead className="px-3">Behind</TableHead>
              <TableHead className="px-3">Failures here</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {consumers.map(({ consumer, readTo, behind, failures }) => (
              <TableRow key={consumer} className="tabular-nums">
                <TableCell className="px-3 py-2.5 font-medium">
                  {SOURCES[consumer].label}
                </TableCell>
                <TableCell className="px-3 py-2.5">
                  {readTo ? `Event ${readTo}` : "Nothing yet"}
                </TableCell>
                <TableCell className="px-3 py-2.5">{behind}</TableCell>
                <TableCell className="px-3 py-2.5">{failures}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {events.length === 0 ? (
        <p className="text-sm text-muted-foreground">No events yet.</p>
      ) : (
        <div className="rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="px-3">Event</TableHead>
                <TableHead className="px-3">Topic</TableHead>
                <TableHead className="px-3">Version</TableHead>
                <TableHead className="px-3">When (UTC)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {events.map(({ id, topic, version, createdAt }) => (
                <TableRow key={id} className="tabular-nums">
                  <TableCell className="px-3 py-2.5">{id}</TableCell>
                  <TableCell className="px-3 py-2.5 font-medium">
                    {topic}
                  </TableCell>
                  <TableCell className="px-3 py-2.5">{version}</TableCell>
                  <TableCell className="px-3 py-2.5 text-muted-foreground">
                    {time.format(createdAt)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
