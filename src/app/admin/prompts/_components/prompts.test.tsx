import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Prompts } from "@/app/admin/prompts/_components/prompts";
import { query } from "@/lib/db";
import { addVersion, setShares } from "@/lib/prompts";
import { PROMPT_NAME } from "@/lib/system-prompt";

vi.mock("@/lib/auth", async () =>
  (await import("@/lib/fixtures/signed-in")).signedIn(),
);

beforeEach(async () => {
  await query("delete from prompts where name = $1", [PROMPT_NAME]);
});

describe("Prompts", () => {
  it("seeds version 1 and shows it with all the traffic", async () => {
    const html = renderToStaticMarkup(await Prompts());

    expect(html).toContain(">workbot/system<");
    expect(html).toContain(">Version 1<");
    expect(html).toContain("Seeded from the code");
    expect(html).toMatch(/name="share-1"[^>]*value="100"/);
    expect(html).toContain("Save the split");
    expect(html).toContain("Add the version");
  });

  it("shows the versions newest first, with their shares, and prefills the latest text", async () => {
    renderToStaticMarkup(await Prompts());
    await addVersion(
      PROMPT_NAME,
      "You are WorkBot.\n<b>Ask</b> one question.",
      "Asks one question",
    );
    await setShares(PROMPT_NAME, { 1: 50, 2: 50 });

    const html = renderToStaticMarkup(await Prompts());

    expect(html.indexOf(">Version 2<")).toBeLessThan(
      html.indexOf(">Version 1<"),
    );
    expect(html).toContain("Asks one question");
    expect(html).toMatch(/name="share-2"[^>]*value="50"/);
    // The prompt is shown as text, never as HTML.
    expect(html).toContain("&lt;b&gt;Ask&lt;/b&gt; one question.");
    expect(html).not.toContain("<b>Ask</b>");
    // The new version form starts from the latest text.
    expect(html).toMatch(/<textarea[^>]*>You are WorkBot\.\n&lt;b&gt;/);
  });
});
