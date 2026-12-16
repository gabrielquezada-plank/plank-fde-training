import type { Metadata } from "next";
import { Suspense } from "react";

import { Traces } from "@/app/admin/traces/_components/traces";

export const metadata: Metadata = {
  title: "Traces · Admin",
  description: "Every model call of the last 24 hours.",
};

export default function AdminTracesPage() {
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Traces</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Every model call of the last 24 hours: what it cost, how long it took,
        whether it failed, and for whom.
      </p>
      <div className="mt-6">
        {/* The numbers render on each request; the fallback is in the static shell. */}
        <Suspense
          fallback={
            <p className="text-sm text-muted-foreground">Loading the traces…</p>
          }
        >
          <Traces />
        </Suspense>
      </div>
    </>
  );
}
