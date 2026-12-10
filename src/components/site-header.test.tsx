import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SiteHeader } from "@/components/site-header";

describe("SiteHeader", () => {
  it("links to the home page, the request list, the policies and admin", () => {
    const markup = renderToStaticMarkup(<SiteHeader />);

    expect(markup).toContain("WorkBot");
    expect(markup).toContain('href="/"');
    expect(markup).toContain('href="/chat"');
    expect(markup).toContain('href="/requests"');
    expect(markup).toContain('href="/policies"');
    expect(markup).toContain('href="/dashboards"');
    expect(markup).toContain('href="/admin"');
    expect(markup).toContain('href="/settings"');
  });

  it("shows the navigation links in semibold", () => {
    const markup = renderToStaticMarkup(<SiteHeader />);
    const links = [...markup.matchAll(/<a [^>]*>/g)]
      .map(([tag]) => tag)
      .filter((tag) =>
        /href="\/(chat|requests|policies|dashboards|admin|settings)"/.test(tag),
      );

    expect(links).toHaveLength(6);
    for (const tag of links) {
      const classes = tag.match(/class="([^"]*)"/)?.[1].split(" ") ?? [];
      expect(classes).toContain("font-semibold");
      expect(classes).not.toContain("font-medium");
    }
  });
});

describe("NavLinks", () => {
  it("marks the section you're in, including its subpages", async () => {
    const { NavLinks } = await import("@/components/site-nav");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const html = renderToStaticMarkup(<NavLinks pathname="/requests/abc" />);
    expect(html).toMatch(/aria-current="page"[^>]*>Requests</);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
  });
});
