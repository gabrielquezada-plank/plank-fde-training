import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import NotFound from "@/app/policies/[slug]/not-found";

describe("policy not-found view", () => {
  it("says the policy was not found, links back to the policies and shows the header", () => {
    const markup = renderToStaticMarkup(<NotFound />);

    expect(markup).toMatch(/<h1[^>]*>Policy not found<\/h1>/);
    expect(markup).toContain('href="/policies"');
    expect(markup).toContain('aria-label="Main"');
  });
});
