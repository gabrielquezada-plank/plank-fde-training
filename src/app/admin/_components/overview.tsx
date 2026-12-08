import { RequestTable } from "@/components/request-table";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { listRequests, STATUS_LABELS, STATUSES } from "@/lib/requests";

const LATEST = 5;

/** A card per status with its count, then the latest requests. */
export async function Overview() {
  const requests = await listRequests();
  const latest = requests.slice(0, LATEST);

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        {STATUSES.map((status) => (
          <Card key={status}>
            <CardHeader>
              <CardTitle className="text-sm font-medium text-muted-foreground">
                {STATUS_LABELS[status]}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-3xl font-semibold tracking-tight">
                {requests.filter((request) => request.status === status).length}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      <h2 className="mt-10 text-lg font-semibold tracking-tight">
        Latest requests
      </h2>
      <div className="mt-4">
        {latest.length > 0 ? (
          <RequestTable requests={latest} />
        ) : (
          <p className="rounded-xl border border-dashed px-6 py-10 text-center text-sm text-muted-foreground">
            No requests yet. New requests show up here.
          </p>
        )}
      </div>
    </>
  );
}
