import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import AdminError from "@/app/admin/error";

describe("AdminError", () => {
  it("shows the reference digest, a retry button and a way back to the admin home", () => {
    const error = Object.assign(new Error("x"), { digest: "abc123" });
    const html = renderToStaticMarkup(
      <AdminError error={error} retry={() => {}} />,
    );

    expect(html).toContain("<h2");
    expect(html).toContain("This page couldn&#x27;t load");
    expect(html).toContain("Reference: abc123");
    expect(html).toMatch(/<button[^>]*>Try again</);
    expect(html).toContain('href="/admin"');
  });

  it("shows no reference when the error has no digest", () => {
    const html = renderToStaticMarkup(
      <AdminError error={new Error("x")} retry={() => {}} />,
    );

    expect(html).not.toContain("Reference:");
    expect(html).toMatch(/<button[^>]*>Try again</);
    expect(html).toContain('href="/admin"');
  });
});
