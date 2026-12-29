import { strToU8, zipSync } from "fflate";

const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** A Word file with this XML as its body. */
export const docxOf = (body: string) =>
  zipSync({
    "[Content_Types].xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    ),
    "_rels/.rels": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    ),
    "word/document.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><w:body>${body}</w:body></w:document>`,
    ),
  }) as Uint8Array<ArrayBuffer>;

/**
 * A minimal Word file, one paragraph per text, with changes written inline
 * as docxText writes them: "the laws of [-Delaware-][+California+]". It
 * fills no template and keeps no style.
 */
export function docxFrom(
  paragraphs: string[],
  author: string,
): Uint8Array<ArrayBuffer> {
  let id = 0;
  const run = (text: string, tag = "t") =>
    `<w:r><w:${tag} xml:space="preserve">${escape(text)}</w:${tag}></w:r>`;
  const change = (element: string, runs: string) =>
    `<w:${element} w:id="${++id}" w:author="${escape(author)}" w:date="2026-12-01T09:00:00Z">${runs}</w:${element}>`;
  return docxOf(
    paragraphs
      .map((paragraph) => {
        const runs = paragraph
          .split(/(\[\+.+?\+\]|\[-.+?-\])/)
          .filter(Boolean)
          .map((part) => {
            const inner = part.slice(2, -2);
            if (/^\[\+.+\+\]$/.test(part)) return change("ins", run(inner));
            if (/^\[-.+-\]$/.test(part)) {
              return change("del", run(inner, "delText"));
            }
            return run(part);
          });
        return `<w:p>${runs.join("")}</w:p>`;
      })
      .join(""),
  );
}

/** A made-up subscription agreement whose law went from one state to another. */
export const AGREEMENT = [
  "Vehicle Tracking Subscription Agreement",
  "This agreement is made on 1 October 2026 between Fieldstone Supply (the Customer) and Routewise Telematics, Inc. (the Provider).",
  "1. Service. The Provider will supply tracking devices and web access for 6 vehicles and answer support requests within 1 business day.",
  "2. Fees. The Customer will pay $54 per vehicle per month, within 30 days of each invoice.",
  "3. Term. This agreement starts on 1 October 2026 and ends on 30 September 2027. It renews for successive 12-month terms unless either party gives notice.",
  "4. Termination. Either party may end this agreement with [-60-][+30+] days' written notice. Either party may end it at once if the other materially breaches it or becomes insolvent.",
  "5. Governing law. This agreement is governed by the laws of the State of [-Delaware-][+California+].",
];
