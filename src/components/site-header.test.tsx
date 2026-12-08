import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SiteHeader } from "@/components/site-header";

describe("SiteHeader", () => {
  it("links to the home page, the request form and settings", () => {
    const markup = renderToStaticMarkup(<SiteHeader />);

    expect(markup).toContain("WorkBot");
    expect(markup).toContain('href="/"');
    expect(markup).toContain('href="/requests/new"');
    expect(markup).toContain('href="/settings"');
  });

  it("shows the navigation links in semibold", () => {
    const markup = renderToStaticMarkup(<SiteHeader />);
    const links = [...markup.matchAll(/<a [^>]*>/g)]
      .map(([tag]) => tag)
      .filter((tag) => /href="\/(requests\/new|settings)"/.test(tag));

    expect(links).toHaveLength(2);
    for (const tag of links) {
      const classes = tag.match(/class="([^"]*)"/)?.[1].split(" ") ?? [];
      expect(classes).toContain("font-semibold");
      expect(classes).not.toContain("font-medium");
    }
  });
});
