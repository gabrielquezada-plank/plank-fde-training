import type { Metadata } from "next";
import { Suspense } from "react";

import { Evals } from "@/app/admin/evals/_components/evals";

export const metadata: Metadata = {
  title: "Evals · Admin",
  description: "Every recorded eval run, the day's fallbacks, and the fleet.",
};

export default function AdminEvalsPage() {
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Evals</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Every recorded eval run per task with its 95% margin, the last 24 hours
        of fallbacks, the framework comparison and the fleet&apos;s numbers.
      </p>
      <div className="mt-6">
        {/* The numbers render on each request; the fallback is in the static shell. */}
        <Suspense
          fallback={
            <p className="text-sm text-muted-foreground">Loading the evals…</p>
          }
        >
          <Evals />
        </Suspense>
      </div>
    </>
  );
}
