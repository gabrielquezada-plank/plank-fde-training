import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import Home from "@/app/page";

describe("the landing page", () => {
  it("links to the chat", () => {
    const html = renderToStaticMarkup(<Home />);

    expect(html).toMatch(/href="\/chat"[^>]*>Ask WorkBot</);
  });
});
