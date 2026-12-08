import type { Metadata } from "next";
import { Suspense } from "react";

import { RequestDetail } from "@/app/requests/[id]/_components/request-detail";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: "Request",
  description: "One request in WorkBot.",
};

export default function RequestPage({ params }: PageProps<"/requests/[id]">) {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-5xl px-6 py-16">
        {/* The id and the request are runtime data; the fallback is in the static shell. */}
        <Suspense
          fallback={
            <p className="text-sm text-muted-foreground">Loading request…</p>
          }
        >
          {params.then(({ id }) => (
            <RequestDetail id={id} />
          ))}
        </Suspense>
      </main>
    </>
  );
}
