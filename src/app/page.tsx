import Link from "next/link";

import { SiteHeader } from "@/components/site-header";
import { buttonVariants } from "@/components/ui/button";
import { customer } from "@/lib/customer";

export default function Home() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-6 px-4 py-16">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
          WorkBot
        </h1>
        <p className="max-w-prose text-lg text-muted-foreground">
          WorkBot is an enterprise workflow platform. It gives teams one place
          to define the repetitive processes they run every day, such as
          approvals, requests and handoffs, and to automate them so work moves
          forward without someone chasing it.
        </p>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Link href="/chat" className={buttonVariants({ size: "lg" })}>
            Ask {customer.assistant}
          </Link>
          <Link
            href="/admin/settings"
            className={buttonVariants({ variant: "outline", size: "lg" })}
          >
            View settings
          </Link>
          <a
            href="/api/health"
            className={buttonVariants({ variant: "outline", size: "lg" })}
          >
            Health check
          </a>
        </div>
      </main>
    </>
  );
}
