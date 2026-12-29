import { describe, expect, it } from "vitest";

import { checkUpload, formatOf, MAX_WORD_TEXT, WORD } from "@/lib/files";
import { docxFrom, docxOf } from "@/lib/fixtures/docx";
import { zipOf } from "@/lib/fixtures/zip";

const bytes = (text: string) =>
  Uint8Array.from(text, (char) => char.charCodeAt(0));

describe("formatOf", () => {
  it("knows a PDF and each image by its signature", () => {
    expect(formatOf(bytes("%PDF-1.7"))).toBe("application/pdf");
    expect(formatOf(bytes("\x89PNG\r\n\x1a\n\0\0"))).toBe("image/png");
    expect(formatOf(bytes("\xff\xd8\xff\xe0"))).toBe("image/jpeg");
    expect(formatOf(bytes("RIFF\0\0\0\0WEBPVP8 "))).toBe("image/webp");
  });

  it("tells Word from Excel by the names of a zip's parts", () => {
    const types = "[Content_Types].xml";
    expect(formatOf(zipOf(types, "word/document.xml"))).toBe(WORD);
    expect(formatOf(zipOf(types, "xl/workbook.xml"))).toBe("xlsx");
    expect(formatOf(zipOf("notes.txt"))).toBeUndefined();
  });

  it("knows no other file, nor a broken or empty one", () => {
    expect(formatOf(bytes("just some text"))).toBeUndefined();
    expect(formatOf(bytes("RIFF\0\0\0\0WAVE"))).toBeUndefined();
    expect(formatOf(bytes("%PD"))).toBeUndefined();
    expect(formatOf(new Uint8Array())).toBeUndefined();
    expect(formatOf(bytes("PK\x03\x04 and then nothing"))).toBeUndefined();
    const whole = zipOf("word/document.xml");
    expect(formatOf(whole.slice(0, whole.length - 10))).toBeUndefined();
  });

  it("never unpacks a part, whose contents may be broken", () => {
    const zip = zipOf("word/document.xml");
    // The part's data starts after its 30-byte header and its name.
    zip.fill(0xff, 30 + "word/document.xml".length, 30 + 17 + 4);
    expect(formatOf(zip)).toBe(WORD);
  });
});

describe("checkUpload", () => {
  it("takes PDFs, images and Word files, and says what is wrong with the rest", () => {
    expect(checkUpload(bytes("%PDF-1.7"))).toEqual({
      mediaType: "application/pdf",
    });
    expect(checkUpload(docxFrom(["Hello"], "A"))).toEqual({ mediaType: WORD });
    for (const other of [bytes("text"), zipOf("xl/workbook.xml")]) {
      expect(checkUpload(other)).toEqual({
        problem: "isn't a PDF, PNG, JPEG, WebP, or Word file",
      });
    }
  });

  it("refuses a Word file that is broken, empty or too long", () => {
    const problem = (file: Uint8Array) => checkUpload(file);
    expect(problem(docxOf("<w:p><w:r></w:p>"))).toEqual({
      problem: "is a Word file WorkBot can't open",
    });
    expect(problem(docxFrom([" "], "A"))).toEqual({
      problem: "has no text to read",
    });
    const page = "a".repeat(MAX_WORD_TEXT);
    expect(problem(docxFrom([page], "A"))).toEqual({ mediaType: WORD });
    expect(problem(docxFrom([`${page}a`], "A"))).toEqual({
      problem: "has more text than WorkBot reads: 200,000 characters",
    });
  });
});
