import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";

/** The 403 page: signed in, with a role below what the page needs. */
export default function Forbidden() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col items-start gap-4 px-6 py-16">
      <h1 className="text-3xl font-bold tracking-tight">
        Your role can&apos;t do this
      </h1>
      <p className="max-w-prose text-muted-foreground">
        You are signed in, but this needs a higher role. An admin can give you a
        key with one.
      </p>
      <Link href="/requests" className={buttonVariants({ variant: "outline" })}>
        Go to the requests
      </Link>
    </main>
  );
}
