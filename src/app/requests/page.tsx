import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { RequestFilters } from "@/app/requests/_components/request-filters";
import { RequestList } from "@/app/requests/_components/request-list";
import { SiteHeader } from "@/components/site-header";
import { buttonVariants } from "@/components/ui/button";
import { Allowed } from "@/components/signed-in";

export const metadata: Metadata = {
  title: "Requests",
  description: "Every request filed in WorkBot, newest first.",
};

export default function RequestsPage({ searchParams }: PageProps<"/requests">) {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-5xl px-6 py-16">
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-3xl font-bold tracking-tight">Requests</h1>
          <Allowed role="agent">
            <Link href="/requests/new" className={buttonVariants()}>
              New request
            </Link>
          </Allowed>
        </div>
        <div className="mt-8 flex flex-col gap-6">
          {/* The filters and list render on each request; the fallback is in the static shell. */}
          <Suspense
            fallback={
              <p className="text-sm text-muted-foreground">Loading requests…</p>
            }
          >
            <RequestFilters searchParams={searchParams} />
            <RequestList searchParams={searchParams} />
          </Suspense>
        </div>
      </main>
    </>
  );
}
