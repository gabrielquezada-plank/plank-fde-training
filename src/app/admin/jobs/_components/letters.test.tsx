import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { LetterTable } from "@/app/admin/jobs/_components/letters";
import type { Letter } from "@/lib/dead-letters";

vi.mock("@/lib/dead-letter-actions", () => ({ sendLetterBack: vi.fn() }));

const letter: Letter = {
  id: "run-1",
  source: "document-approval",
  event: {},
  owner: "Ana",
  error: "The PDF is malformed",
  createdAt: new Date("2026-12-31T09:00:00Z"),
  sentAt: null,
  sentBy: null,
  blocked: null,
};
const markup = (change: Partial<Letter> = {}) =>
  renderToStaticMarkup(
    <LetterTable
      letters={[{ ...letter, ...change }]}
      counts={[{ source: "document-approval", owner: "Ana", count: 3 }]}
    />,
  );

describe("LetterTable", () => {
  it("shows the counts, the error and the button", () => {
    const html = markup();
    expect(html).toContain(">3</span>");
    expect(html).toContain("The PDF is malformed");
    expect(html).toContain('aria-label="Send back Documents, Ana"');
  });

  it("says who sent one back, or why it can't be, instead of the button", () => {
    const sent = markup({ sentAt: letter.createdAt, sentBy: "Bo" });
    expect(sent).toContain("by Bo");
    const blocked = markup({ blocked: "Its file was deleted" });
    expect(blocked).toContain("Its file was deleted");
    for (const html of [sent, blocked]) expect(html).not.toContain("<button");
  });
});
