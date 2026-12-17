import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { MemoryList } from "@/app/settings/_components/memory-list";

const status = vi.hoisted(() => ({ pending: false }));
vi.mock("react-dom", async (original) => ({
  ...(await original<typeof import("react-dom")>()),
  useFormStatus: () => status,
}));

vi.mock("@/lib/memory-actions", () => ({
  forgetMemory: vi.fn(),
  forgetAllMemories: vi.fn(),
}));

const memories = [
  {
    id: "1b0f8f0e-1111-4c4c-9a9a-000000000001",
    kind: "case" as const,
    text: "The person is handling the refund case for order 4411.",
  },
  {
    id: "1b0f8f0e-1111-4c4c-9a9a-000000000002",
    kind: "preference" as const,
    text: "The person prefers short answers.",
  },
  {
    id: "1b0f8f0e-1111-4c4c-9a9a-000000000003",
    kind: "people" as const,
    text: "The person runs the support team.",
  },
];

beforeEach(() => {
  status.pending = false;
});

describe("MemoryList", () => {
  it("shows each Forget button enabled, with its aria-label, while idle", () => {
    const markup = renderToStaticMarkup(<MemoryList memories={memories} />);

    expect(markup).toContain(
      'aria-label="Forget: The person prefers short answers."',
    );
    expect(markup).not.toMatch(/<button[^>]*\sdisabled=""/);
    expect(markup).not.toContain("animate-spin");
    expect(markup).not.toContain("Forgetting…");
  });

  it("disables each Forget button with a spinner and 'Forgetting…' while its form is pending", () => {
    status.pending = true;
    const markup = renderToStaticMarkup(<MemoryList memories={memories} />);

    const forgetButtons =
      markup.match(/<button[^>]*aria-label="Forget: [^"]*"[^>]*>/g) ?? [];
    expect(forgetButtons).toHaveLength(3);
    for (const button of forgetButtons) {
      expect(button).toMatch(/\sdisabled=""/);
    }
    expect(markup).toContain("animate-spin");
    expect(markup).toContain("Forgetting…");
  });

  it("groups the memories by kind, in a fixed order, with a Forget button each", () => {
    const markup = renderToStaticMarkup(<MemoryList memories={memories} />);

    const order = [
      "Preferences",
      "The person prefers short answers.",
      "People, teams and systems",
      "The person runs the support team.",
      "Cases",
      "The person is handling the refund case for order 4411.",
      "Forget everything",
    ].map((text) => markup.indexOf(text));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(markup.match(/>Forget</g)).toHaveLength(3);
  });

  it("says so when nothing is kept, with no buttons", () => {
    const markup = renderToStaticMarkup(<MemoryList memories={[]} />);

    expect(markup).toContain("hasn&#x27;t kept anything");
    expect(markup).not.toContain("Forget");
  });
});
