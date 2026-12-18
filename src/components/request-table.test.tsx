import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { RequestTable, type TableSort } from "@/components/request-table";
import type { WorkRequest } from "@/lib/request-model";

const html = (node: React.ReactNode) => renderToStaticMarkup(<>{node}</>);

const request: WorkRequest = {
  id: "5f1c2b7e-8a4d-4c1e-9b3a-2d6e7f8a9b0c",
  title: "Reset a customer's password",
  details: "The customer is locked out of their account.",
  team: "support",
  priority: "normal",
  status: "open",
  createdAt: "2026-10-01T09:00:00.000Z",
};

const sort: TableSort = {
  column: "title",
  dir: "asc",
  hrefs: {
    title: "/requests?sort=title&dir=desc",
    team: "/requests?sort=team&dir=asc",
    priority: "/requests?sort=priority&dir=desc",
    status: "/requests?sort=status&dir=asc",
    created: "/requests?sort=created&dir=desc",
  },
};

describe("RequestTable", () => {
  it("marks the Created date up as a time element when sorted", () => {
    const markup = html(<RequestTable requests={[request]} sort={sort} />);
    expect(markup).toMatch(
      /<time dateTime="2026-10-01T09:00:00.000Z">Oct 1, 2026<\/time>/,
    );
  });

  it("shows no Created header and no time element without a sort", () => {
    const markup = html(<RequestTable requests={[request]} />);
    expect(markup).not.toContain(">Created<");
    expect(markup).not.toContain("<time");
  });

  it("sets aria-sort on the active Request header and links it to its sort href", () => {
    const markup = html(<RequestTable requests={[request]} sort={sort} />);
    expect(markup).toMatch(
      /<th[^>]*aria-sort="ascending"[^>]*><a [^>]*href="\/requests\?sort=title&amp;dir=desc"[^>]*>Request/,
    );
  });
});
