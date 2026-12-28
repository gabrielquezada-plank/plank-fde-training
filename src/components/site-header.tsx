import { BotIcon } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { NavLinks, SiteNav } from "@/components/site-nav";
import { PendingButton } from "@/components/pending-button";
import { buttonVariants } from "@/components/ui/button";
import { currentUser } from "@/lib/auth";
import { signOut } from "@/lib/auth-actions";

/** The links for the user's role, then their name, or a way to sign in. */
async function UserNav() {
  const user = await currentUser();
  return (
    <div className="flex items-center gap-3">
      <SiteNav role={user?.role} />
      {user ? (
        <form
          action={signOut}
          className="flex items-center gap-2 border-l pl-3"
        >
          <span className="max-w-32 truncate text-sm" title={user.role}>
            {user.name}
          </span>
          <PendingButton label="Sign out" busyLabel="Signing out…" />
        </form>
      ) : (
        <Link
          href="/sign-in"
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          Sign in
        </Link>
      )}
    </div>
  );
}

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b bg-card/85 backdrop-blur supports-backdrop-filter:bg-card/70">
      <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between gap-4 px-6">
        <Link
          href="/"
          className="flex items-center gap-2 text-lg font-bold tracking-tight"
        >
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <BotIcon aria-hidden className="size-4.5" />
          </span>
          WorkBot
        </Link>
        {/* The path and the user are request data; the plain links render in the shell. */}
        <Suspense fallback={<NavLinks />}>
          <UserNav />
        </Suspense>
      </div>
    </header>
  );
}
