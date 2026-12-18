import type { Metadata } from "next";
import Link from "next/link";

import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: "Request not found",
  description: "This request doesn't exist or was deleted.",
};

/** Shown when RequestDetail calls notFound() for an unknown request id. */
export default function RequestNotFound() {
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
        <div className="mt-6 flex flex-col gap-4">
          <h1 className="text-3xl font-bold tracking-tight">
            Request not found
          </h1>
          <p className="max-w-prose text-muted-foreground">
            This request doesn&apos;t exist or was deleted.
          </p>
        </div>
      </main>
    </>
  );
}
