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
  it("links to Overview and Settings under an Admin label", () => {
    const html = renderToStaticMarkup(<AdminNav />);

    expect(html).toMatch(/<p[^>]*uppercase[^>]*>Admin<\/p>/);
    expect(html).toMatch(/href="\/admin"[^>]*>Overview</);
    expect(html).toMatch(/href="\/admin\/settings"[^>]*>Settings</);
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
