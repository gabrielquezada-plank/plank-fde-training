import type { Metadata } from "next";
import { Suspense } from "react";

import { Overview } from "@/app/admin/_components/overview";

export const metadata: Metadata = {
  title: "Admin",
  description: "An overview of the requests filed in WorkBot.",
};

export default function AdminPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Requests by status, and the latest ones filed.
      </p>
      <div className="mt-8">
        {/* The counts render on each request; the fallback is in the static shell. */}
        <Suspense
          fallback={
            <p className="text-sm text-muted-foreground">Loading overview…</p>
          }
        >
          <Overview />
        </Suspense>
      </div>
    </>
  );
}
