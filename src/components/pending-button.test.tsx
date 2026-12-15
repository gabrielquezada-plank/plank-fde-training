import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PendingButton } from "@/components/pending-button";

const status = vi.hoisted(() => ({ pending: false }));
vi.mock("react-dom", async (original) => ({
  ...(await original<typeof import("react-dom")>()),
  useFormStatus: () => status,
}));

const button = () =>
  renderToStaticMarkup(
    <PendingButton
      icon={<svg data-icon="film" />}
      label="Attach a recording"
      busyLabel="Reading the recording…"
    />,
  );

beforeEach(() => {
  status.pending = false;
});

describe("PendingButton", () => {
  it("shows its icon and label while its form is idle", () => {
    const html = button();
    expect(html).toContain('data-icon="film"');
    expect(html).toContain("Attach a recording");
    expect(html).not.toMatch(/<button[^>]*\sdisabled=""/);
  });

  it("is disabled with a spinner and the busy label while its form runs", () => {
    status.pending = true;
    const html = button();
    expect(html).toMatch(/<button[^>]*\sdisabled=""/);
    expect(html).toContain("animate-spin");
    expect(html).toContain("Reading the recording…");
    expect(html).not.toContain('data-icon="film"');
  });
});
