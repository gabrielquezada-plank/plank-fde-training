import { notFound } from "next/navigation";

import { Documents } from "@/app/requests/[id]/_components/documents";
import { Recordings } from "@/app/requests/[id]/_components/recordings";
import { Research } from "@/app/requests/[id]/_components/research";
import { StatusButtons } from "@/app/requests/[id]/_components/status-buttons";
import {
  PriorityBadge,
  StatusBadge,
  TeamBadge,
} from "@/components/request-badges";
import { track } from "@/lib/analytics";
import { listDocuments } from "@/lib/documents";
import { customer } from "@/lib/customer";
import { listRecordings } from "@/lib/recordings";
import { latestReport } from "@/lib/reports";
import { getRequest } from "@/lib/requests";
import { requireUser } from "@/lib/auth";
import { permits } from "@/lib/roles";

// UTC so the server renders the same text wherever it runs.
const fullTime = new Intl.DateTimeFormat("en-US", {
  dateStyle: "full",
  timeStyle: "long",
  timeZone: "UTC",
});

/** One request in full. An unknown id renders the not-found page. */
export async function RequestDetail({ id }: { id: string }) {
  const { role } = await requireUser("viewer");
  const works = permits(role, "agent");
  const [request, report, recordings, documents] = await Promise.all([
    getRequest(id),
    latestReport(id),
    listRecordings(id),
    listDocuments(id),
  ]);
  if (!request) notFound();

  await track(
    "request_viewed",
    { requestId: request.id, team: request.team, status: request.status },
    { pageView: true },
  );

  return (
    <article>
      <h1 className="text-3xl font-bold tracking-tight">{request.title}</h1>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <TeamBadge team={request.team} teams={customer.teams} />
        <PriorityBadge priority={request.priority} />
        <StatusBadge status={request.status} />
      </div>
      <p className="mt-4 text-sm text-muted-foreground">
        Created{" "}
        <time dateTime={request.createdAt}>
          {fullTime.format(new Date(request.createdAt))}
        </time>
      </p>
      <p className="mt-8 max-w-prose whitespace-pre-wrap">{request.details}</p>
      {works && (
        <div className="mt-8">
          <StatusButtons id={request.id} status={request.status} />
        </div>
      )}
      <Documents documents={documents} />
      <Research id={request.id} report={report} works={works} />
      <Recordings id={request.id} recordings={recordings} works={works} />
    </article>
  );
}
