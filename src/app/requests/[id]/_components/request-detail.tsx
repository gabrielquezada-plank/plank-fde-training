import { notFound } from "next/navigation";

import { StatusButtons } from "@/app/requests/[id]/_components/status-buttons";
import { statusBadge } from "@/components/request-table";
import { Badge } from "@/components/ui/badge";
import { getRequest, STATUS_LABELS } from "@/lib/requests";

/**
 * The minimum detail page WB-13 needs: the title, the status badge and the
 * status buttons. The full detail page arrives separately.
 */
export async function RequestDetail({ id }: { id: string }) {
  const request = await getRequest(id);
  if (!request) notFound();

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-bold tracking-tight">{request.title}</h1>
        <Badge variant={statusBadge[request.status]}>
          {STATUS_LABELS[request.status]}
        </Badge>
      </div>
      <p className="mt-4 whitespace-pre-wrap">{request.details}</p>
      <div className="mt-8">
        <StatusButtons id={request.id} status={request.status} />
      </div>
    </>
  );
}
