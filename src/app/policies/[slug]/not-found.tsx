import Link from "next/link";

import { SiteHeader } from "@/components/site-header";
import { buttonVariants } from "@/components/ui/button";

export default function PolicyNotFound() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-4 px-4 py-16">
        <p className="font-mono text-sm text-muted-foreground">404</p>
        <h1 className="text-3xl font-bold tracking-tight">Policy not found</h1>
        <p className="max-w-prose text-muted-foreground">
          The policy you asked for doesn&apos;t exist or has moved.
        </p>
        <Link
          href="/policies"
          className={buttonVariants({ className: "w-fit" })}
        >
          Back to policies
        </Link>
      </main>
    </>
  );
}
