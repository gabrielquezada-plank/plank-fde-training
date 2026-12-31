import type { GetResponse, NotFound } from "@/app/api/documents/[id]/types";
import { authorized } from "@/lib/auth";
import { listDocuments } from "@/lib/documents";
import { getItem, type InboxStatus } from "@/lib/inbox";
import { getRequest } from "@/lib/requests";

/** Seconds until the next look is worth it; none once the run is over. */
const RETRY_AFTER: Partial<Record<InboxStatus, number>> = {
  received: 2,
  extracted: 2,
  // A person answers this one, within 3 days.
  awaiting_review: 60,
};

/** How a document's reading goes, and what it filed once it's done. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await authorized(request, "agent");
  if (user instanceof Response) return user;
  const item = await getItem((await params).id);
  if (!item) {
    return Response.json(
      { error: "There is no document with that id." } satisfies NotFound,
      { status: 404 },
    );
  }

  const { id, name, status, kind, error, requestId } = item;
  const filed = status === "stored" && requestId ? requestId : undefined;
  const body: GetResponse = {
    id,
    name,
    status,
    kind,
    error,
    review: status === "awaiting_review" ? (item.review ?? []) : [],
    request: (filed && (await getRequest(filed))) || null,
    document:
      (filed &&
        (await listDocuments(filed)).find((kept) => kept.name === name)) ||
      null,
  };
  const wait = RETRY_AFTER[status];
  return Response.json(body, {
    headers: wait ? { "retry-after": String(wait) } : {},
  });
}
