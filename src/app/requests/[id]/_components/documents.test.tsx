import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  DocumentFields,
  Documents,
} from "@/app/requests/[id]/_components/documents";
import type { StoredDocument } from "@/lib/documents";

const DOCUMENT: StoredDocument = {
  id: "11111111-1111-4111-8111-111111111111",
  requestId: "22222222-2222-4222-8222-222222222222",
  type: "invoice",
  name: "acme-INV-4471.pdf",
  data: {
    vendor: { name: "Acme Supplies Co.", address: null },
    number: "INV-4471",
    due: "2026-10-31",
    lines: [
      { description: "Shelving", quantity: 4, unitPrice: 310, amount: 1240 },
    ],
    total: 1551.35,
    terms: null,
  },
  confidence: { vendor: 1, number: 1, due: 0.5, lines: 0.9, total: 1 },
  review: ["due", "terms"],
  path: "text",
  createdAt: "2026-12-15T18:00:00.000Z",
};

describe("DocumentFields", () => {
  it("shows each field as WorkBot read it, with Check on the fields to review", () => {
    const html = renderToStaticMarkup(<DocumentFields document={DOCUMENT} />);
    expect(html).toContain("Acme Supplies Co.");
    expect(html).toContain("INV-4471");
    expect(html).toContain("1,551.35");
    expect(html).toContain("Shelving · 4 · 310 · 1,240");
    expect(html).toMatch(/Due<\/dt>.*?2026-10-31.*?Check/);
    expect(html).toMatch(/Terms<\/dt>.*?—.*?Check/);
    expect(html.match(/>Check</g)).toHaveLength(2);
    expect(html).toContain("WorkBot&#x27;s confidence: 0.50");
  });

  it("says each Check badge's confidence for screen readers, or that there was none", () => {
    const html = renderToStaticMarkup(
      <DocumentFields
        document={{
          ...DOCUMENT,
          data: { ...DOCUMENT.data, issued: "2026-10-01" },
          review: ["number", "issued"],
          confidence: { number: 0.42 },
        }}
      />,
    );
    expect(html).toContain(
      '<span class="sr-only">WorkBot&#x27;s confidence: 0.42</span>',
    );
    expect(html).toContain(
      '<span class="sr-only">WorkBot didn&#x27;t score this field</span>',
    );
    expect(html.match(/>Check/g)).toHaveLength(2);
    expect(html.match(/class="sr-only"/g)).toHaveLength(2);
  });
});

describe("a contract's changes", () => {
  it("underlines inserted text, strikes deleted text, and says which aloud", () => {
    const html = renderToStaticMarkup(
      <DocumentFields
        document={{
          ...DOCUMENT,
          type: "contract",
          review: [],
          data: {
            law: "California",
            changes: [
              { type: "deleted", text: "Delaware" },
              { type: "inserted", text: "California" },
            ],
          },
        }}
      />,
    );
    expect(html).toMatch(/deleted: <\/span><del[^>]*>Delaware<\/del>/);
    expect(html).toMatch(/inserted: <\/span><ins[^>]*>California<\/ins>/);
    expect(html).toContain("<span>California</span>");
  });
});

describe("Documents", () => {
  it("lists each document with its kind and name, and is empty without one", () => {
    const html = renderToStaticMarkup(<Documents documents={[DOCUMENT]} />);
    expect(html).toContain("Invoice");
    expect(html).toContain("acme-INV-4471.pdf");
    expect(html).toContain("2 to check");
    expect(renderToStaticMarkup(<Documents documents={[]} />)).toBe("");
  });

  it("says how the document was read, and nothing for one with no path", () => {
    const html = (path: StoredDocument["path"]) =>
      renderToStaticMarkup(<Documents documents={[{ ...DOCUMENT, path }]} />);
    expect(html("text")).toContain("read from its text");
    expect(html("file")).toContain("read from the file itself");
    expect(html(null)).not.toContain("read from");
  });
});
