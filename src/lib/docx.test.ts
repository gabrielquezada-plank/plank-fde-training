import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { changesIn, docxText } from "@/lib/docx";
import { AGREEMENT, docxFrom, docxOf } from "@/lib/fixtures/docx";

const p = (inner: string) => `<w:p>${inner}</w:p>`;
const r = (text: string) => `<w:r><w:t>${text}</w:t></w:r>`;
const d = (text: string) => `<w:r><w:delText>${text}</w:delText></w:r>`;

describe("docxText", () => {
  it("reads back the paragraphs docxFrom wrote, changes in place", () => {
    const text = docxText(docxFrom(AGREEMENT, "Dana Whitfield"));
    expect(text).toBe(AGREEMENT.join("\n"));
    expect(changesIn(text)).toEqual([
      { type: "deleted", text: "60" },
      { type: "inserted", text: "30" },
      { type: "deleted", text: "Delaware" },
      { type: "inserted", text: "California" },
    ]);
  });

  it("puts a bar between a table's cells and a row on each line", () => {
    const cell = (inner: string) => `<w:tc>${inner}</w:tc>`;
    const table = `<w:tbl><w:tr>${cell(p(r("Vehicles")))}${cell(p(r("6")))}</w:tr><w:tr>${cell(p(r("Fee")) + p(r("monthly")))}${cell(p(`<w:ins>${r("$54")}</w:ins>`))}</w:tr></w:tbl>`;
    expect(docxText(docxOf(p(r("Terms")) + table + p(r("End"))))).toBe(
      "Terms\nVehicles | 6\nFee monthly | [+$54+]\nEnd",
    );
  });

  it("joins a change split over runs, and reads a move as a deletion and an insertion", () => {
    expect(
      docxText(
        docxOf(
          p(
            `${r("Cali")}<w:ins>${r("for")}</w:ins><w:ins>${r("nia")}</w:ins>`,
          ) +
            p(
              `<w:moveFrom>${r("Old")}</w:moveFrom><w:moveTo>${r("New")}</w:moveTo>`,
            ),
        ),
      ),
    ).toBe("Cali[+fornia+]\n[-Old-][+New+]");
  });

  it("reads text inserted by one person and deleted by another as deleted", () => {
    expect(
      docxText(docxOf(p(`<w:ins><w:del>${d("maybe")}</w:del></w:ins>`))),
    ).toBe("[-maybe-]");
  });

  it("marks a paragraph split or joined by a change, unless its text says so", () => {
    const mark = (change: string) =>
      `<w:pPr><w:rPr><w:${change}/></w:rPr></w:pPr>`;
    expect(
      docxText(
        docxOf(
          p(mark("del") + r("One")) +
            p(`${mark("ins")}<w:ins>${r("Two")}</w:ins>`),
        ),
      ),
    ).toBe("One[-¶-]\n[+Two+]");
  });

  it("reads tabs, line breaks and entities, and not tab stops", () => {
    expect(
      docxText(
        docxOf(
          p(
            `<w:pPr><w:tabs><w:tab/></w:tabs></w:pPr><w:r><w:t>A &amp; B</w:t><w:tab/><w:t>C</w:t><w:br/><w:t>D</w:t></w:r>`,
          ),
        ),
      ),
    ).toBe("A & B\tC\nD");
  });

  it("doesn't take marks typed in the text for changes", () => {
    const typed = docxText(
      docxOf(p(r("Pay [+100+] or [-5-]") + `<w:ins>${r("x+] [-y")}</w:ins>`)),
    );
    expect(changesIn(typed)).toEqual([{ type: "inserted", text: "x+] [-y" }]);
  });

  it("refuses a broken file, an unknown entity and one that unpacks too large", () => {
    const xml = (text: string) =>
      zipSync({ "word/document.xml": strToU8(text) });
    expect(() => docxText(docxOf("<w:p>"))).toThrow();
    expect(() =>
      docxText(
        xml('<!DOCTYPE d [<!ENTITY x SYSTEM "file:///etc/passwd">]><d>&x;</d>'),
      ),
    ).toThrow();
    expect(() => docxText(xml(" ".repeat(20 * 1024 * 1024 + 1)))).toThrow(
      /over 20 MB/,
    );
  });
});
