import { describe, expect, it } from "vitest";

import {
  isDocumentFile,
  parseDocument,
  readKnowledge,
  readSection,
  SECTIONS,
} from "@/lib/knowledge";
import { readPolicies } from "@/lib/policies";

/** The 8 policies from Day 4, which keep their /policies/<slug> URLs. */
const DAY_4_POLICIES = [
  "customer-refunds",
  "data-retention",
  "expense-reimbursement",
  "incident-response",
  "remote-work",
  "support-response-times",
  "travel-booking",
  "vendor-onboarding",
];

/** Headings that say nothing on their own, which search would return bare. */
const VAGUE =
  /^(details|other|overview|more|notes?|general|misc\w*|info\w*|before|after|on the day)$/i;

const headings = (body: string) =>
  body
    .split("\n")
    .filter((line) => line.startsWith("## "))
    .map((line) => line.slice(3).trim());

describe("the knowledge base", () => {
  it("holds 52 documents in 5 sections", async () => {
    const counts = Object.fromEntries(
      await Promise.all(
        SECTIONS.map(async (s) => [s, (await readSection(s)).length]),
      ),
    );
    expect(counts).toEqual({
      policies: 12,
      manuals: 12,
      it: 10,
      faq: 10,
      people: 8,
    });
    expect(await readKnowledge()).toHaveLength(52);
  });

  it("gives every document a path, valid front matter and 3 to 6 headings that stand alone", async () => {
    for (const doc of await readKnowledge()) {
      expect(doc.path).toBe(`${doc.section}/${doc.slug}`);
      const found = headings(doc.body);
      expect(found.length, doc.path).toBeGreaterThanOrEqual(3);
      expect(found.length, doc.path).toBeLessThanOrEqual(6);
      for (const heading of found) {
        expect(heading, `${doc.path}: ${heading}`).not.toMatch(VAGUE);
      }
      expect(new Set(found).size, `${doc.path} repeats a heading`).toBe(
        found.length,
      );
    }
  });

  it("uses each slug once across the whole knowledge base", async () => {
    const slugs = (await readKnowledge()).map((doc) => doc.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it("keeps the Day 4 policies in the policies section", async () => {
    const slugs = (await readPolicies()).map((p) => p.slug);
    expect(slugs).toEqual(expect.arrayContaining(DAY_4_POLICIES));
  });

  it("skips the folder's AGENTS.md and CLAUDE.md", () => {
    expect(isDocumentFile("AGENTS.md")).toBe(false);
    expect(isDocumentFile("CLAUDE.md")).toBe(false);
    expect(isDocumentFile("returns.md")).toBe(true);
  });

  it("accepts People as an owner, and names the file when front matter is wrong", () => {
    const source = (owner: string) =>
      `---\ntitle: Sick leave\nslug: sick-leave\nowner: ${owner}\nsummary: When you are ill.\nupdated: 2026-02-20\n---\n\n## Telling your manager\n`;
    expect(parseDocument(source("People"), "sick-leave.md").owner).toBe(
      "People",
    );
    expect(() => parseDocument(source("Legal"), "sick-leave.md")).toThrow(
      /sick-leave\.md[\s\S]*owning team/,
    );
  });
});
