import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";

export default function Home() {
  return (
    <>
      <header className="border-b">
        <div className="mx-auto flex h-14 w-full max-w-3xl items-center justify-between px-4">
          <Link href="/" className="font-semibold tracking-tight">
            WorkBot
          </Link>
          <Link
            href="/settings"
            className={buttonVariants({ variant: "ghost", size: "sm" })}
          >
            Settings
          </Link>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-6 px-4 py-16">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          WorkBot
        </h1>
        <p className="max-w-prose text-lg text-muted-foreground">
          WorkBot is an enterprise workflow platform. It gives teams one place
          to define the repetitive processes they run every day, such as
          approvals, requests and handoffs, and to automate them so work moves
          forward without someone chasing it.
        </p>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Link href="/settings" className={buttonVariants({ size: "lg" })}>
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
