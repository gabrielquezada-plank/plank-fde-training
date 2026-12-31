import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AdminNav } from "@/app/admin/_components/admin-nav";

const navigation = vi.hoisted(() => ({ segment: null as string | null }));
vi.mock("next/navigation", () => ({
  useSelectedLayoutSegment: () => navigation.segment,
}));

const linkTo = (html: string, href: string) =>
  html.match(new RegExp(`<a [^>]*href="${href}"[^>]*>`))?.[0] ?? "";

beforeEach(() => {
  navigation.segment = null;
});

describe("AdminNav", () => {
  it("links to Overview, Inbox, Sheets, Traces, Prompts, Requests, Tickets, Assistant and Settings under an Admin label", () => {
    const html = renderToStaticMarkup(<AdminNav />);

    expect(html).toMatch(/<p[^>]*uppercase[^>]*>Admin<\/p>/);
    expect(html).toMatch(/href="\/admin"[^>]*>Overview</);
    expect(html).toMatch(/href="\/admin\/requests"[^>]*>Requests</);
    expect(html).toMatch(/href="\/admin\/inbox"[^>]*>Inbox</);
    // Inbox sits between Overview and Requests.
    expect(html.indexOf(">Overview<")).toBeLessThan(html.indexOf(">Inbox<"));
    expect(html).toMatch(/href="\/admin\/sheets"[^>]*>Sheets</);
    expect(html).toMatch(/href="\/admin\/traces"[^>]*>Traces</);
    // Traces sits between Inbox and Requests.
    expect(html.indexOf(">Inbox<")).toBeLessThan(html.indexOf(">Traces<"));
    expect(html).toMatch(/href="\/admin\/prompts"[^>]*>Prompts</);
    // Prompts follows Traces, before Requests.
    expect(html.indexOf(">Traces<")).toBeLessThan(html.indexOf(">Prompts<"));
    expect(html.indexOf(">Prompts<")).toBeLessThan(html.indexOf(">Requests<"));
    expect(html.indexOf(">Overview<")).toBeLessThan(html.indexOf(">Requests<"));
    expect(html.indexOf(">Requests<")).toBeLessThan(
      html.indexOf(">Assistant<"),
    );
    expect(html).toMatch(/href="\/admin\/tickets"[^>]*>Tickets</);
    // Tickets sits between Requests and Assistant.
    expect(html.indexOf(">Requests<")).toBeLessThan(html.indexOf(">Tickets<"));
    expect(html.indexOf(">Tickets<")).toBeLessThan(html.indexOf(">Assistant<"));
    expect(html).toMatch(/href="\/admin\/assistant"[^>]*>Assistant</);
    expect(html).toMatch(/href="\/admin\/settings"[^>]*>Settings</);
    // Assistant sits between Overview and Settings.
    expect(html.indexOf(">Overview<")).toBeLessThan(
      html.indexOf(">Assistant<"),
    );
    expect(html.indexOf(">Assistant<")).toBeLessThan(
      html.indexOf(">Settings<"),
    );
  });

  it("offers Jobs to admins only", () => {
    const shown = (role: "agent" | "admin") =>
      linkTo(renderToStaticMarkup(<AdminNav role={role} />), "/admin/jobs");
    expect(shown("admin")).not.toBe("");
    expect(shown("agent")).toBe("");
  });

  it("highlights Assistant on /admin/assistant", () => {
    navigation.segment = "assistant";
    const html = renderToStaticMarkup(<AdminNav />);

    expect(linkTo(html, "/admin/assistant")).toContain('aria-current="page"');
    expect(linkTo(html, "/admin")).not.toContain("aria-current");
  });

  it("highlights Overview on /admin", () => {
    const html = renderToStaticMarkup(<AdminNav />);

    expect(linkTo(html, "/admin")).toContain('aria-current="page"');
    expect(linkTo(html, "/admin")).toContain("bg-muted");
    expect(linkTo(html, "/admin/settings")).not.toContain("aria-current");
  });

  it("highlights Settings on /admin/settings", () => {
    navigation.segment = "settings";
    const html = renderToStaticMarkup(<AdminNav />);

    expect(linkTo(html, "/admin/settings")).toContain('aria-current="page"');
    expect(linkTo(html, "/admin")).not.toContain("aria-current");
  });
});
