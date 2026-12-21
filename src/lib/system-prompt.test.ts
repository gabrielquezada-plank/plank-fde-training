import { describe, expect, it } from "vitest";

import { SYSTEM_PROMPT } from "@/lib/system-prompt";

describe("SYSTEM_PROMPT", () => {
  it("stays under 200 words", () => {
    expect(SYSTEM_PROMPT.split(/\s+/).filter(Boolean).length).toBeLessThan(200);
  });

  it("has its 4 parts: who WorkBot is, sources, safety and style", () => {
    expect(SYSTEM_PROMPT).toMatch(/^You are WorkBot/);
    for (const part of ["Sources.", "Safety.", "Style."]) {
      expect(SYSTEM_PROMPT).toContain(part);
    }
  });

  it("asks each source to be named by its title and path, with an example", () => {
    const sources = paragraph("Sources.");
    expect(sources).toContain("every document");
    expect(sources).toContain("title");
    expect(sources).toContain("path");
    expect(sources).toContain("in parentheses");
    expect(sources).toContain("Returning an item (faq/returns)");
  });

  it("keeps the Safety and Style paragraphs unchanged", () => {
    expect(paragraph("Safety.")).toBe(
      "Safety. Never state a limit, amount or deadline that you cannot source from a document. Never share one employee's personal details, such as salary, contact details or health, with another. You cannot approve anything or make commitments for the company; say who can. Send incidents to Operations, and HR matters such as pay, leave or conduct to the HR team.",
    );
    expect(paragraph("Style.")).toBe(
      "Style. Be brief, friendly and plain. Answer first, then add only the detail the person needs. Use short lists for steps.",
    );
  });
});

/** The paragraph of SYSTEM_PROMPT that starts with `start`. */
function paragraph(start: string): string {
  const found = SYSTEM_PROMPT.split("\n\n").find((p) => p.startsWith(start));
  if (!found) throw new Error(`no paragraph starts with "${start}"`);
  return found;
}
