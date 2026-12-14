import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { InvestigateButton } from "@/components/investigate-button";

// useFormStatus only reports pending inside a form being submitted; set it.
const status = vi.hoisted(() => ({ pending: false }));
vi.mock("react-dom", async (original) => ({
  ...(await original<typeof import("react-dom")>()),
  useFormStatus: () => ({ pending: status.pending }),
}));

beforeEach(() => {
  status.pending = false;
});

describe("InvestigateButton", () => {
  it("says Investigate when the request has no report", () => {
    const html = renderToStaticMarkup(<InvestigateButton again={false} />);
    expect(html).toContain(">Investigate</button>");
    expect(html).not.toMatch(/<button[^>]*\sdisabled=""/);
  });

  it("says Investigate again when there is a report", () => {
    const html = renderToStaticMarkup(<InvestigateButton again />);
    expect(html).toContain("Investigate again");
  });

  it("disables itself with a spinner and Investigating… while the action runs", () => {
    status.pending = true;
    const html = renderToStaticMarkup(<InvestigateButton again />);
    expect(html).toMatch(/<button[^>]*\sdisabled=""/);
    expect(html).toContain("animate-spin");
    expect(html).toContain("Investigating…");
    expect(html).not.toContain("Investigate again");
  });
});
