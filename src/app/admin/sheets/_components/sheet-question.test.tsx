import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { Answer } from "@/app/admin/sheets/_components/sheet-question";

vi.mock("@/lib/sheet-actions", () => ({ askSheet: vi.fn() }));

describe("Answer", () => {
  it("shows the answer, each query with its rows, and the refused one", () => {
    const html = renderToStaticMarkup(
      <Answer
        result={{
          answer: "Ana sold the most.",
          stopped: "answered",
          dollars: 0.0012,
          queries: [
            { sql: "drop table sheet", error: "Only SELECT" },
            {
              sql: "select rep from sheet",
              result: {
                columns: ["rep"],
                rows: [["<b>Ana</b>"], [null]],
                more: true,
              },
            },
          ],
        }}
      />,
    );
    expect(html).toContain("Ana sold the most.");
    expect(html).toContain("drop table sheet");
    expect(html).toContain("Refused: Only SELECT");
    expect(html).toContain("&lt;b&gt;Ana&lt;/b&gt;");
    expect(html).toContain("The first 2 rows; the query has more.");
    expect(html).toContain("$0.0012");
  });

  it("says when there is no answer, or no query behind it", () => {
    const html = renderToStaticMarkup(
      <Answer
        result={{ answer: null, stopped: "time", queries: [], dollars: 0 }}
      />,
    );
    expect(html).toContain("stopped before it had an answer");
    expect(html).toContain("ran no query");
  });
});
