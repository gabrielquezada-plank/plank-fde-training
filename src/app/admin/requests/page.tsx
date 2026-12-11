import type { Metadata } from "next";
import { Suspense } from "react";

import { AdminRequests } from "@/app/admin/requests/_components/admin-requests";

export const metadata: Metadata = {
  title: "Requests · Admin",
  description: "Manage the requests filed in WorkBot.",
};

export default function AdminRequestsPage() {
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Requests</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Every request, newest first. Deleting one removes it for good.
      </p>
      <div className="mt-8">
        {/* The list renders on each request; the fallback is in the static shell. */}
        <Suspense
          fallback={
            <p className="text-sm text-muted-foreground">Loading requests…</p>
          }
        >
          <AdminRequests />
        </Suspense>
      </div>
    </>
  );
}
