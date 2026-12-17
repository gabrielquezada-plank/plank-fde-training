import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import NotFound from "./not-found";

test("the not-found page is in the site's own style, with a way back", () => {
  const html = renderToStaticMarkup(<NotFound />);

  expect(html).toContain(">Page not found<");
  expect(html).toContain("That page doesn&#x27;t exist on the WorkBot site.");
  expect(html).toContain('href="/"');
  expect(html).toContain("Back to WorkBot");
  expect(html).toContain("max-w-5xl px-6");
  expect(html).toContain("text-muted");
});
