import { describe, expect, it } from "vitest";

import { pdfOf } from "@/lib/fixtures/pdf";
import { pdfPages, scanned } from "@/lib/pdf";

describe("pdfPages", () => {
  it("returns each page's text in order, and leaves the caller's bytes", async () => {
    const bytes = pdfOf("Invoice INV-4471", "", "Total 1750");
    const before = bytes.slice();
    expect(await pdfPages(bytes)).toEqual([
      "Invoice INV-4471",
      "",
      "Total 1750",
    ]);
    expect(bytes).toEqual(before);
  });

  it("throws for a broken PDF, and for one over 100 pages", async () => {
    await expect(
      pdfPages(new TextEncoder().encode("%PDF-1.7")),
    ).rejects.toThrow();
    await expect(
      pdfPages(pdfOf(...Array<string>(101).fill("Page"))),
    ).rejects.toThrow(/over 100 pages/);
  });
});

describe("scanned", () => {
  it("is true under 50 letters and digits a page on average", () => {
    expect(scanned(["a".repeat(49)])).toBe(true);
    expect(scanned(["a".repeat(50)])).toBe(false);
    expect(scanned(["é1".repeat(50), ""])).toBe(false);
    expect(scanned(["a".repeat(99), ""])).toBe(true);
    expect(scanned([`${"a".repeat(49)} .,-\n`])).toBe(true);
    expect(scanned([])).toBe(true);
  });
});
