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
      <div className="mx-auto flex h-14 w-full max-w-3xl items-center justify-between px-4">
        <Link href="/" className="font-semibold tracking-tight">
          WorkBot
        </Link>
        <nav className="flex items-center gap-1">
          <Link href="/requests" className={navLink}>
            Requests
          </Link>
          <Link href="/admin/settings" className={navLink}>
            Settings
          </Link>
        </nav>
      </div>
    </header>
  );
}
