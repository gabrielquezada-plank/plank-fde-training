import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { RequestForm } from "@/app/requests/new/_components/request-form";

describe("RequestForm", () => {
  const html = renderToStaticMarkup(
    <RequestForm
      teams={[
        { value: "operations", label: "Operations" },
        { value: "support", label: "Support" },
        { value: "finance", label: "Finance" },
      ]}
      priorities={[
        { value: "low", label: "Low" },
        { value: "normal", label: "Normal" },
        { value: "high", label: "High" },
      ]}
      defaultPriority="normal"
    />,
  );

  it("has a title input, a details textarea and native selects", () => {
    expect(html).toMatch(/<input[^>]*name="title"/);
    expect(html).toMatch(/<textarea[^>]*name="details"/);
    expect(html).toMatch(/<select[^>]*name="team"/);
    expect(html).toMatch(/<select[^>]*name="priority"/);
  });

  it("offers every team and priority by its label, with Normal selected", () => {
    for (const [value, label] of [
      ["operations", "Operations"],
      ["support", "Support"],
      ["finance", "Finance"],
      ["low", "Low"],
      ["high", "High"],
    ]) {
      expect(html).toMatch(
        new RegExp(`<option[^>]*value="${value}"[^>]*>${label}</option>`),
      );
    }
    expect(html).toMatch(
      /<option[^>]*value="normal"[^>]*selected=""[^>]*>Normal</,
    );
  });

  it("has a submit button and shows no errors at first", () => {
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*>Submit request/);
    expect(html).not.toContain('aria-invalid="true"');
  });
});
