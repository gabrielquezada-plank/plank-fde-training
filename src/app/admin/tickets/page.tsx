import type { Metadata } from "next";
import { Suspense } from "react";

import { Contacts } from "@/app/admin/tickets/_components/contacts";
import { Freshness } from "@/app/admin/tickets/_components/freshness";
import {
  ReconcileButton,
  SyncButton,
} from "@/app/admin/tickets/_components/sync-button";
import { Tickets } from "@/app/admin/tickets/_components/tickets";
import { Allowed } from "@/components/signed-in";

export const metadata: Metadata = {
  title: "Tickets · Admin",
  description:
    "The local copy of the customer's tickets, how fresh it is, Sync now and Reconcile now.",
};

export default function AdminTicketsPage() {
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Tickets</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            The copy of the ticketing system that the assistant searches: pulled
            every 15 minutes, pushed by GitHub&apos;s webhook between pulls, and
            reconciled in full each night.
          </p>
        </div>
        <div className="flex flex-wrap items-start gap-2">
          <Allowed role="agent">
            <SyncButton />
            <ReconcileButton />
          </Allowed>
        </div>
      </div>
      <div className="mt-6">
        <Suspense
          fallback={
            <p className="text-sm text-muted-foreground">Measuring the copy…</p>
          }
        >
          <Freshness />
        </Suspense>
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
      <h2 className="mt-10 text-xl font-semibold tracking-tight">Contacts</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        The people and businesses on tickets and documents, after the rules in
        content/rules.rules and the customer&apos;s rules: each row lists what a
        rule changed.
      </p>
      <div className="mt-4">
        <Suspense
          fallback={
            <p className="text-sm text-muted-foreground">
              Loading the contacts…
            </p>
          }
        >
          <Contacts />
        </Suspense>
      </div>
    </>
  );
}
