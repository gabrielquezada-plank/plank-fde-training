import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";

export function SiteHeader() {
  return (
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
  );
}
