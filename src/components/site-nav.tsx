"use client";

import { cn } from "cn";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { buttonVariants } from "@/components/ui/button";
import { ENTITY_PAGES } from "@/lib/entities/pages";

export const NAV_LINKS = [
  { href: "/chat", label: "Chat" },
  { href: "/requests", label: "Requests" },
  { href: "/voice", label: "Voice" },
  { href: "/policies", label: "Policies" },
  { href: "/dashboards", label: "Dashboards" },
  { href: "/admin", label: "Admin" },
  { href: "/settings", label: "Settings" },
  // The generated customer entities' pages (content/entities/).
  ...ENTITY_PAGES.filter((page) => page.access === "customer").map(
    ({ href, label }) => ({ href, label }),
  ),
];

/** The header's links, with the section you're in highlighted. */
export function NavLinks({ pathname = "" }: { pathname?: string }) {
  return (
    <nav aria-label="Main" className="flex items-center gap-1">
      {NAV_LINKS.map(({ href, label }) => {
        const current = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            aria-current={current ? "page" : undefined}
            className={cn(
              buttonVariants({ variant: "ghost", size: "sm" }),
              "font-semibold text-muted-foreground",
              current && "bg-muted text-foreground",
            )}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

/**
 * Reads the current path to highlight its section. It must render inside
 * Suspense, with plain NavLinks as the fallback, so pages still prerender.
 */
export function SiteNav() {
  return <NavLinks pathname={usePathname() ?? ""} />;
}
