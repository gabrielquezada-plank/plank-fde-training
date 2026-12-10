import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import AssistantPage from "@/app/admin/assistant/page";

describe("/admin/assistant", () => {
  it("shows the chat in a fixed-height panel under an Assistant title", () => {
    const html = renderToStaticMarkup(<AssistantPage />);

    expect(html).toMatch(/<h1[^>]*>Assistant<\/h1>/);
    expect(html).toContain("h-[32rem]");
    expect(html).toContain('placeholder="Message WorkBot"');
  });
});
