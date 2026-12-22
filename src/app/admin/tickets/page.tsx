import type { Metadata } from "next";
import { Suspense } from "react";

import { SyncButton } from "@/app/admin/tickets/_components/sync-button";
import { Tickets } from "@/app/admin/tickets/_components/tickets";

export const metadata: Metadata = {
  title: "Tickets · Admin",
  description: "The local copy of the customer's tickets, and Sync now.",
};

export default function AdminTicketsPage() {
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Tickets</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            The copy of the ticketing system that the assistant searches, pulled
            every 15 minutes from what changed since the last pull.
          </p>
        </div>
        <SyncButton />
      </div>
      <div className="mt-6">
        {/* The copy renders on each request; the fallback is in the static shell. */}
        <Suspense
          fallback={
            <p className="text-sm text-muted-foreground">
              Loading the tickets…
            </p>
          }
        >
          <Tickets />
        </Suspense>
      </div>
    </>
  );
}
