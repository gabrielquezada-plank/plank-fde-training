import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PolicyTable } from "@/app/policies/_components/policy-table";
import type { Policy } from "@/lib/policies";

const policy: Policy = {
  title: "Customer refunds",
  slug: "customer-refunds",
  owner: "Support",
  summary: "What agents can refund.",
  updated: "2026-06-30",
  body: "Body.",
};

describe("PolicyTable", () => {
  it("has Policy, Owner and Updated columns", () => {
    const html = renderToStaticMarkup(<PolicyTable policies={[policy]} />);
    const headers = [...html.matchAll(/<th[^>]*>([^<]+)</g)].map((m) => m[1]);
    expect(headers).toEqual(["Policy", "Owner", "Updated"]);
  });

  it("links each title to its page and shows its owner and updated date", () => {
    const html = renderToStaticMarkup(<PolicyTable policies={[policy]} />);
    expect(html).toMatch(
      /<a[^>]*href="\/policies\/customer-refunds"[^>]*>Customer refunds<\/a>/,
    );
    expect(html).toContain(">Support<");
    expect(html).toContain('dateTime="2026-06-30"');
  });

  it("shows an empty state with no table when there are no policies", () => {
    const html = renderToStaticMarkup(<PolicyTable policies={[]} />);
    expect(html).toContain("No policies yet.");
    expect(html).toContain("border-dashed");
    expect(html).not.toContain("<table");
  });
});
