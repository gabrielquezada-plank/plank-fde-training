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
});
