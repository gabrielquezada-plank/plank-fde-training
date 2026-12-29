import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Traces } from "@/app/admin/traces/_components/traces";
import { query } from "@/lib/db";
import { recordTrace } from "@/lib/tracing";

vi.mock("@/lib/auth", async () =>
  (await import("@/lib/fixtures/signed-in")).signedIn(),
);

beforeEach(async () => {
  await query("delete from traces");
});

const VISITOR = "2b1f12fa-6b1d-4c63-9a52-1f0e2d3c4b5a";

describe("Traces", () => {
  it("shows the totals, spend by caller and prompt, and the latest calls", async () => {
    await recordTrace({
      caller: VISITOR,
      name: "chat",
      prompt: "workbot/system@1",
      model: "claude-haiku-5-5",
      input: 2512,
      output: 327,
      cached: 1463,
      dollars: 0.0003,
      ms: 1892,
      ok: true,
    });
    await recordTrace({
      caller: "api",
      name: "intake",
      model: "claude-haiku-5-5",
      input: 0,
      output: 0,
      cached: 0,
      ms: 120,
      ok: false,
      error: "Overloaded",
    });

    const html = renderToStaticMarkup(await Traces());

    expect(html).toContain(">Calls<");
    expect(html).toMatch(/>2<\/p>/);
    expect(html).toContain("$0.0003");
    expect(html).toContain("50.0%");
    // A visitor's id by its first 8 characters, the whole id on hover.
    expect(html).toContain(`title="${VISITOR}">2b1f12fa<`);
    expect(html).toContain(">api<");
    expect(html).toContain(">workbot/system@1<");
    expect(html).toContain("2512 / 1463 / 327");
    expect(html).toContain(">1892 ms<");
    expect(html).toContain(">ok<");
    expect(html).toMatch(/title="Overloaded"[^>]*>error</);
    expect(html).toContain(
      '<span class="text-xs whitespace-normal text-muted-foreground">Overloaded</span>',
    );
    // An unpriced call shows no spend rather than $0.
    expect(html).toContain(">—<");
  });

  it("shows only the end of a phone's number", async () => {
    await recordTrace({
      caller: "whatsapp:+15105550142",
      name: "chat",
      model: "claude-haiku-5-5",
      input: 1,
      output: 1,
      cached: 0,
      ms: 100,
      ok: true,
    });
    const html = renderToStaticMarkup(await Traces());
    expect(html).toContain(">whatsapp:…0142<");
    expect(html).not.toContain("5105550142");
  });

  it("shows no error text under an ok call or a failed call without an error", async () => {
    await recordTrace({
      caller: "api",
      name: "chat",
      model: "claude-haiku-5-5",
      input: 1,
      output: 1,
      cached: 0,
      ms: 100,
      ok: true,
    });
    await recordTrace({
      caller: "api",
      name: "intake",
      model: "claude-haiku-5-5",
      input: 0,
      output: 0,
      cached: 0,
      ms: 120,
      ok: false,
    });

    const html = renderToStaticMarkup(await Traces());

    expect(html).toContain(">ok<");
    expect(html).toContain(">error<");
    expect(html).not.toContain("whitespace-normal");
  });

  it("says there were no calls", async () => {
    const html = renderToStaticMarkup(await Traces());
    expect(html).toContain("No model calls in the last 24 hours.");
    expect(html).toContain("— / — ms");
  });
});
