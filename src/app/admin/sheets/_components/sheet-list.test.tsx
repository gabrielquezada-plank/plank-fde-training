import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SheetCard } from "@/app/admin/sheets/_components/sheet-list";
import type { Total } from "@/lib/sheets";

const render = (totals: Total[] | null, unread = 0) =>
  renderToStaticMarkup(
    <SheetCard
      sheet={{
        id: "7e57e700-0000-4000-8000-000000000002",
        name: "sales-2025.xlsx",
        columns: [
          { name: "unit_price", header: "Unit price", type: "DOUBLE", unread },
        ],
        totals,
        rowCount: 50_000,
        createdAt: new Date("2026-12-29T14:00:00Z"),
      }}
    />,
  );

describe("SheetCard", () => {
  it("shows the size, the columns with their types, and a total that reconciles", () => {
    const html = render([{ column: "total", stated: 12.5, sum: 12.5 }]);
    expect(html).toContain("50,000 rows · 1 column");
    expect(html).toMatch(/<code>unit_price<\/code><span[^>]*>DOUBLE</);
    expect(html).toContain("Reconciles");
  });

  it("says by how much a total is off, which cells it couldn't read, and that there are no totals", () => {
    expect(render([{ column: "total", stated: 15, sum: 12.5 }])).toContain(
      "a difference of 2.5",
    );
    expect(render([{ column: "total", stated: null, sum: 12.5 }])).toContain(
      "no saved result",
    );
    expect(render(null, 3)).toContain("3 in unit_price");
    expect(render(null)).toContain("No totals row to check.");
  });
});
