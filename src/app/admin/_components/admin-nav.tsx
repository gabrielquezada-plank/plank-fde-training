"use client";

import { cn } from "cn";
import Link from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";

const links = [
  { href: "/admin", label: "Overview", segment: null },
  { href: "/admin/settings", label: "Settings", segment: "settings" },
] as const;

/** The admin side navigation. The link for the current page is highlighted. */
export function AdminNav() {
  // The segment below /admin: null on /admin itself, "settings" on /admin/settings.
  const segment = useSelectedLayoutSegment();

  return (
    <nav aria-label="Admin" className="flex flex-col gap-1">
      {links.map((link) => {
        const current = link.segment === segment;
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={current ? "page" : undefined}
            className={cn(
              "rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
              current && "bg-muted font-medium text-foreground",
            )}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
