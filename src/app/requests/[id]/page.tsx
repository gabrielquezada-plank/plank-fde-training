import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { RequestDetail } from "@/app/requests/[id]/_components/request-detail";
import { SiteHeader } from "@/components/site-header";

// The Investigate action runs the analyst, and attaching a recording reads
// its frames (a 2-minute one is 8 model calls); both can take minutes. This
// sets the time limit for every Server Action the page uses.
export const maxDuration = 300;

export const metadata: Metadata = {
  title: "Request",
  description: "One request in WorkBot, with its details and status.",
};

export default function RequestPage({ params }: PageProps<"/requests/[id]">) {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-5xl px-6 py-16">
        <Link
          href="/requests"
          className="text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          ← All requests
        </Link>
        <div className="mt-6">
          {/* params are runtime data: the request streams in after the shell. */}
          <Suspense
            fallback={
              <p className="text-sm text-muted-foreground">Loading request…</p>
            }
          >
            {params.then(({ id }) => (
              <RequestDetail id={id} />
            ))}
          </Suspense>
        </div>
      </main>
    </>
  );
}
