import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { RequestTable } from "@/app/requests/_components/request-table";
import { SiteHeader } from "@/components/site-header";
import { buttonVariants } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Requests",
  description: "Every request filed in WorkBot, newest first.",
};

export default function RequestsPage() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-5xl px-6 py-16">
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-2xl font-semibold tracking-tight">Requests</h1>
          <Link href="/requests/new" className={buttonVariants()}>
            New request
          </Link>
        </div>
        <div className="mt-8">
          {/* The list renders on each request; the fallback is in the static shell. */}
          <Suspense
            fallback={
              <p className="text-sm text-muted-foreground">Loading requests…</p>
            }
          >
            <RequestTable />
          </Suspense>
        </div>
      </main>
    </>
  );
}
