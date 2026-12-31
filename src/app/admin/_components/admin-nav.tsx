"use client";

import { cn } from "cn";
import Link from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";

import { ENTITY_PAGES } from "@/lib/entities/pages";
import { permits, type Role } from "@/lib/roles";

const links = [
  { href: "/admin", label: "Overview", segment: null },
  { href: "/admin/inbox", label: "Inbox", segment: "inbox" },
  { href: "/admin/calls", label: "Calls", segment: "calls" },
  { href: "/admin/sheets", label: "Sheets", segment: "sheets" },
  { href: "/admin/traces", label: "Traces", segment: "traces" },
  { href: "/admin/prompts", label: "Prompts", segment: "prompts" },
  { href: "/admin/evals", label: "Evals", segment: "evals" },
  { href: "/admin/requests", label: "Requests", segment: "requests" },
  { href: "/admin/tickets", label: "Tickets", segment: "tickets" },
  { href: "/admin/assistant", label: "Assistant", segment: "assistant" },
  {
    href: "/admin/channels",
    label: "Channels",
    segment: "channels",
    role: "admin" as const,
  },
  {
    href: "/admin/jobs",
    label: "Jobs",
    segment: "jobs",
    role: "admin" as const,
  },
  {
    href: "/admin/users",
    label: "Users",
    segment: "users",
    role: "admin" as const,
  },
  { href: "/admin/settings", label: "Settings", segment: "settings" },
  // The generated entities' pages (content/entities/), by their folder.
  ...ENTITY_PAGES.filter((page) => page.access === "employee").map(
    ({ href, label }) => ({ href, label, segment: href.split("/")[2] }),
  ),
];

/**
 * The admin side navigation. The link for the current page is highlighted,
 * and one that needs a higher role than the user's is left out.
 */
export function AdminNav({ role = "viewer" }: { role?: Role }) {
  // The segment below /admin: null on /admin itself, otherwise the page's
  // folder, such as "requests" on /admin/requests.
  const segment = useSelectedLayoutSegment();

  return (
    <nav aria-label="Admin" className="flex flex-col gap-1">
      <p className="mb-2 text-xs font-medium tracking-wider text-muted-foreground uppercase">
        Admin
      </p>
      {links
        .filter((link) => !link.role || permits(role, link.role))
        .map((link) => {
          const current = link.segment === segment;
          return (
            <Link
              key={link.href}
              href={link.href}
              aria-current={current ? "page" : undefined}
              className={cn(
                "-mx-3 rounded-lg px-3 py-2 text-base font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
                current && "bg-muted text-foreground",
              )}
            >
              {link.label}
            </Link>
          );
        })}
    </nav>
  );
}
