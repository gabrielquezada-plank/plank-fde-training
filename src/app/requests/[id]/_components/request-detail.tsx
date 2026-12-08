import { notFound } from "next/navigation";

import { StatusButtons } from "@/app/requests/[id]/_components/status-buttons";
import { PriorityBadge, StatusBadge } from "@/components/request-badges";
import { Badge } from "@/components/ui/badge";
import { track } from "@/lib/analytics";
import { TEAM_LABELS } from "@/lib/request-model";
import { getRequest } from "@/lib/requests";

// UTC so the server renders the same text wherever it runs.
const fullTime = new Intl.DateTimeFormat("en-US", {
  dateStyle: "full",
  timeStyle: "long",
  timeZone: "UTC",
});

/** One request in full. An unknown id renders the not-found page. */
export async function RequestDetail({ id }: { id: string }) {
  const request = await getRequest(id);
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
        <Badge variant="outline">{TEAM_LABELS[request.team]}</Badge>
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
      <div className="mt-8">
        <StatusButtons id={request.id} status={request.status} />
      </div>
    </article>
  );
}
