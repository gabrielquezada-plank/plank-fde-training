import type { Metadata } from "next";
import { Suspense } from "react";

import { Events } from "@/app/admin/jobs/_components/events";
import { Letters } from "@/app/admin/jobs/_components/letters";
import { settings } from "@/lib/customer";

export const metadata: Metadata = {
  title: "Jobs · Admin",
  description: "The background work that gave up, and how far the events are.",
};

export default function AdminJobsPage() {
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Jobs</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Background work that gave up: a failure that trying again can&apos;t
        fix, or one that lasted through 3 more tries. Fix the cause, then send
        it back, once. Each is deleted after{" "}
        {settings.retentionDays.deadLetters} days.
      </p>
      <div className="mt-6">
        <Suspense
          fallback={
            <p className="text-sm text-muted-foreground">Loading the jobs…</p>
          }
        >
          <Letters />
        </Suspense>
      </div>
      <h2 className="mt-10 text-xl font-semibold tracking-tight">Events</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Each new request tells its team and the analytics, a few seconds after
        it is filed. An event that fails 3 times moves to the list above, and
        the ones after it go on. When a service is out, its events wait. Each is
        deleted after {settings.retentionDays.events} days, once both have read
        it.
      </p>
      <div className="mt-6">
        <Suspense
          fallback={
            <p className="text-sm text-muted-foreground">Loading the events…</p>
          }
        >
          <Events />
        </Suspense>
      </div>
    </>
  );
}
