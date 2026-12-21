import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const expected: Record<
  string,
  { kind: string; fields: Record<string, unknown> }
> = JSON.parse(
  readFileSync(
    join(process.cwd(), "content/eval/documents/expected.json"),
    "utf8",
  ),
);

const invoices = Object.entries(expected).filter(
  ([, doc]) => doc.kind === "invoice",
);

describe("invoice issue dates in expected.json", () => {
  it.each(invoices)("%s labels issued as an ISO date", (_file, doc) => {
    expect(doc.fields.issued).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("labels the issue date of every invoice", () => {
    const issued = Object.fromEntries(
      invoices.map(([file, doc]) => [file, doc.fields.issued]),
    );
    expect(issued).toEqual({
      "invoice-1.html": "2026-10-01",
      "invoice-2.html": "2026-10-16",
      "invoice-3.html": "2026-11-03",
      "invoice-4.html": "2026-10-14",
      "invoice-5.html": "2026-10-20",
      "invoice-6.html": "2026-10-01",
      "invoice-7.html": "2026-10-01",
      "invoice-8.html": "2026-09-14",
      "invoice-9.html": "2026-10-01",
    });
  });
});
