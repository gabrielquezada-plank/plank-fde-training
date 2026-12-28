import Link from "next/link";

import { RequestTable } from "@/components/request-table";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { STATUS_LABELS, STATUSES } from "@/lib/request-model";
import { listRequests } from "@/lib/requests";
import { requireUser } from "@/lib/auth";

const LATEST = 5;

/** A card per status with its count, then the latest requests. */
export async function Overview() {
  await requireUser("viewer");
  const requests = await listRequests();
  const latest = requests.slice(0, LATEST);

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        {STATUSES.map((status) => (
          <Card key={status}>
            <CardHeader>
              <CardTitle className="text-base font-semibold text-muted-foreground">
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

      <div className="mt-10 flex items-center justify-between gap-4">
        <h2 className="text-xl font-bold tracking-tight">Latest requests</h2>
        <Link
          href="/requests"
          className={buttonVariants({
            variant: "ghost",
            size: "sm",
            className: "font-semibold",
          })}
        >
          All requests
        </Link>
      </div>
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
