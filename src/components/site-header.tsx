import { BotIcon } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { NavLinks, SiteNav } from "@/components/site-nav";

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
        {/* The path is request data; the plain links render in the shell. */}
        <Suspense fallback={<NavLinks />}>
          <SiteNav />
        </Suspense>
      </div>
    </header>
  );
}
