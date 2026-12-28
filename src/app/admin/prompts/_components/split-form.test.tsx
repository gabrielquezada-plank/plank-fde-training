import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PromptState } from "@/lib/prompt-actions";
import type { PromptVersion } from "@/lib/prompts";

// The state the mocked useActionState returns, set by each test.
const actionState = vi.hoisted(() => ({ current: {} as PromptState }));

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useActionState: () => [actionState.current, () => {}, false],
}));

vi.mock("@/lib/prompt-actions", () => ({
  saveSplit: async () => ({}),
}));

// Imported after the mocks, so SplitForm gets the mocked modules.
const { SplitForm } =
  await import("@/app/admin/prompts/_components/split-form");

const versions: PromptVersion[] = [
  {
    name: "workbot/system",
    version: 2,
    text: "You are WorkBot.",
    note: "Asks one question",
    createdAt: "2026-10-25T00:00:00.000Z",
    share: 50,
  },
  {
    name: "workbot/system",
    version: 1,
    text: "You are WorkBot, older.",
    note: "Seeded from the code",
    createdAt: "2026-10-24T00:00:00.000Z",
    share: 50,
  },
];

const render = () =>
  renderToStaticMarkup(<SplitForm readOnly={false} versions={versions} />);

beforeEach(() => {
  actionState.current = {};
});

describe("SplitForm", () => {
  it("confirms with a status message when the split is saved", () => {
    actionState.current = { saved: true };

    expect(render()).toMatch(/role="status"[^>]*>Split saved\./);
  });

  it("shows the error in an alert, and no saved message", () => {
    actionState.current = { error: "The shares must add up to 100." };

    const html = render();

    expect(html).toMatch(/role="alert"[^>]*>The shares must add up to 100\./);
    expect(html).not.toContain("Split saved.");
  });

  it("shows neither message before anything is saved", () => {
    const html = render();

    expect(html).not.toContain('role="status"');
    expect(html).not.toContain('role="alert"');
    expect(html).not.toContain("Split saved.");
  });
});
