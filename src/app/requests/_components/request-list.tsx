import Link from "next/link";

import { RequestTable } from "@/components/request-table";
import { buttonVariants } from "@/components/ui/button";
import { listRequests } from "@/lib/requests";

/** Every request, newest first. listRequests runs at request time. */
export async function RequestList() {
  const requests = await listRequests();

  if (requests.length === 0) {
    return (
      <div className="flex flex-col items-center gap-1 rounded-xl border border-dashed px-6 py-10 text-center">
        <p className="font-medium">No requests yet</p>
        <p className="text-sm text-muted-foreground">
          When someone files a request, it shows up here.
        </p>
        <Link
          href="/requests/new"
          className={buttonVariants({ variant: "outline", className: "mt-3" })}
        >
          File the first request
        </Link>
      </div>
    );
  }

  return <RequestTable requests={requests} />;
}
