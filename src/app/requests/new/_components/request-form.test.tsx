import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { RequestForm } from "@/app/requests/new/_components/request-form";

describe("RequestForm", () => {
  const html = renderToStaticMarkup(
    <RequestForm
      teams={["operations", "support", "finance"]}
      priorities={["low", "normal", "high"]}
      defaultPriority="normal"
    />,
  );

  it("has a title input, a details textarea and native selects", () => {
    expect(html).toMatch(/<input[^>]*name="title"/);
    expect(html).toMatch(/<textarea[^>]*name="details"/);
    expect(html).toMatch(/<select[^>]*name="team"/);
    expect(html).toMatch(/<select[^>]*name="priority"/);
  });

  it("offers every team and priority, with normal selected", () => {
    for (const value of ["operations", "support", "finance", "low", "high"]) {
      expect(html).toContain(`<option`);
      expect(html).toContain(`value="${value}"`);
    }
    expect(html).toMatch(/<option[^>]*value="normal"[^>]*selected=""/);
  });

  it("has a submit button and shows no errors at first", () => {
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*>Submit request/);
    expect(html).not.toContain('aria-invalid="true"');
  });
});
