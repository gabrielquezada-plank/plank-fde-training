import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import NotFound from "@/app/requests/[id]/not-found";

describe("request not-found view", () => {
  const html = renderToStaticMarkup(<NotFound />);

  it("says the request was not found", () => {
    expect(html).toMatch(/<h1[^>]*>Request not found<\/h1>/);
    expect(html).toMatch(
      /<p[^>]*>This request doesn&#x27;t exist or was deleted\.<\/p>/,
    );
  });

  it("links back to the request list", () => {
    expect(html).toMatch(/href="\/requests"[^>]*>[^<]*All requests/);
  });

  it("renders the site header, with its main navigation", () => {
    expect(html).toContain('aria-label="Main"');
  });
});
