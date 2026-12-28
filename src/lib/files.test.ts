import { describe, expect, it } from "vitest";

import { formatOf, READABLE_NAMES, readableType } from "@/lib/files";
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
    expect(formatOf(zipOf(types, "word/document.xml"))).toBe("docx");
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
    expect(formatOf(zip)).toBe("docx");
  });
});

describe("readableType", () => {
  it("takes what the message lists, and not Word or Excel yet", () => {
    expect(READABLE_NAMES).toBe("PDF, PNG, JPEG, or WebP");
    expect(readableType(bytes("%PDF-1.7"))).toBe("application/pdf");
    expect(readableType(zipOf("word/document.xml"))).toBeUndefined();
    expect(readableType(zipOf("xl/workbook.xml"))).toBeUndefined();
  });
});
