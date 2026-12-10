import { cn } from "cn";
import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";

const navLink = cn(
  buttonVariants({ variant: "ghost", size: "sm" }),
  "font-semibold",
);

export function SiteHeader() {
  return (
    <header className="border-b">
      <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between px-6">
        <Link href="/" className="text-lg font-bold tracking-tight">
          WorkBot
        </Link>
        <nav className="flex items-center gap-1">
          <Link href="/chat" className={navLink}>
            Chat
          </Link>
          <Link href="/requests" className={navLink}>
            Requests
          </Link>
          <Link href="/policies" className={navLink}>
            Policies
          </Link>
          <Link href="/dashboards" className={navLink}>
            Dashboards
          </Link>
          <Link href="/admin" className={navLink}>
            Admin
          </Link>
          <Link href="/settings" className={navLink}>
            Settings
          </Link>
        </nav>
      </div>
    </header>
  );
}
