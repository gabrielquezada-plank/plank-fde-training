import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Evals, Sparkline } from "@/app/admin/evals/_components/evals";
import { query } from "@/lib/db";
import type { readBoard, ScoreLine } from "@/lib/scoreboard";
import { recordTrace } from "@/lib/tracing";

vi.mock("@/lib/auth", async () =>
  (await import("@/lib/fixtures/signed-in")).signedIn(),
);

const board = vi.hoisted(() => ({
  value: undefined as Awaited<ReturnType<typeof readBoard>> | undefined,
}));
vi.mock("@/lib/scoreboard", async (original) => ({
  ...(await original<typeof import("@/lib/scoreboard")>()),
  readBoard: async () => board.value,
}));

const line = (mean: number, commit: string, at: string): ScoreLine => ({
  task: "chat",
  commit,
  cases: 34,
  runs: 2,
  suite: "full",
  route: "anthropic/small",
  prompt: "workbot/system@1",
  mean,
  sd: 0.21,
  margin: 0.05,
  hard: 0,
  dollars: 0.0687,
  p95: 4100,
  at,
});

beforeEach(async () => {
  await query("delete from traces");
});

describe("Evals", () => {
  it("shows each task's runs with their margins, the fallbacks, the frameworks and the fleet", async () => {
    board.value = {
      lines: [
        line(0.89, "f6584f5", "2026-12-21T10:00:00.000Z"),
        line(0.93, "a1b2c3d", "2026-12-22T03:00:00.000Z"),
      ],
      frameworks: [
        {
          framework: "openai",
          time: "54.1 s (10.8 s)",
          toolCalls: "56 (11)",
          dollars: "$0.0105 ($0.0021)",
          findings: "27 (5)",
        },
      ],
      fleet: {
        base: "day-22",
        merged: 48,
        hours: 6.4,
        perHour: 7.5,
        reverts: 1,
        median: 95,
        p90: 240,
        at: "2026-12-20T18:00:00.000Z",
      },
    };
    for (const [model, ok] of [
      ["claude-haiku-5-5", false],
      ["claude-sonnet-5-5", true],
    ] as const) {
      await recordTrace({
        caller: "web",
        name: "chat",
        model,
        input: 10,
        output: 1,
        cached: 0,
        ms: 100,
        ok,
      });
    }

    const html = renderToStaticMarkup(await Evals());

    expect(html).toContain("last 0.93 ± 0.05");
    expect(html).toContain("Last 2 means: 0.89, 0.93");
    // Newest first.
    expect(html.indexOf("a1b2c3d")).toBeLessThan(html.indexOf("f6584f5"));
    expect(html).toContain("34 × 2");
    expect(html).toContain("workbot/system@1");
    expect(html).toContain("1 failed calls, 1 answered by the next model.");
    expect(html).toContain("100.0%");
    expect(html).toContain("$0.0105 ($0.0021)");
    expect(html).toContain(
      "Into day-22: 48 tasks merged in 6.4 hours (7.5 an hour), 1 reverted.",
    );
  });

  it("says what to run when nothing is recorded yet", async () => {
    board.value = { lines: [], frameworks: [], fleet: undefined };
    const html = renderToStaticMarkup(await Evals());
    expect(html).toContain("No recorded run yet");
    expect(html).toContain("No model calls in the last 24 hours.");
    expect(html).toContain("No fleet numbers yet");
  });
});

describe("Sparkline", () => {
  it("draws 1 at the top and 0 at the bottom", () => {
    const html = renderToStaticMarkup(<Sparkline means={[0, 1]} />);
    expect(html).toContain('points="0.0,28.0 120.0,0.0"');
  });
});
