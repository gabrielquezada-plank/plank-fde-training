import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { EXAMPLES, Generator } from "@/components/generator";

describe("Generator", () => {
  it("offers the 3 examples: a dashboard, a form and a timeline", () => {
    expect(EXAMPLES).toHaveLength(3);
    expect(EXAMPLES[0]).toMatch(/dashboard/i);
    expect(EXAMPLES[1]).toMatch(/form/i);
    expect(EXAMPLES[2]).toMatch(/timeline/i);
  });

  it("shows a prompt box, the Generate button and the example buttons", () => {
    const markup = renderToStaticMarkup(<Generator teams={[]} />);

    expect(markup).toContain('aria-label="Describe the page"');
    expect(markup).toContain("Generate");
    expect(markup).toContain("An operations dashboard");
    expect(markup).toContain("A form to file an IT request");
    expect(markup).toContain("A timeline of the latest requests");
  });

  it("starts with no page, so the first description makes a new one", () => {
    const markup = renderToStaticMarkup(<Generator teams={[]} />);

    expect(markup).not.toContain("Start over");
    expect(markup).not.toContain("Update page");
  });
});
