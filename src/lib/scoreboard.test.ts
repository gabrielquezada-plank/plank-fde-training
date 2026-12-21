import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

import { detectable, parseEvalArgs } from "@/lib/eval";
import {
  FLOOR,
  frameworkTotals,
  gate,
  linesOf,
  margin,
  parseScoreboard,
  report,
  REPORT_MARK,
  type ScoreLine,
  type TaskRun,
} from "@/lib/scoreboard";

const run = (
  task: TaskRun["task"],
  scores: number[],
  hard: string[] = [],
): TaskRun => ({
  task,
  cases: scores.map((score, i) => ({
    id: `case-${i}`,
    kind: "knowledge",
    verdicts: [
      {
        score,
        reason: hard.includes(`case-${i}`) ? 'Contains "secret".' : "Fine.",
        ...(hard.includes(`case-${i}`) && { hard: true }),
      },
    ],
  })),
  dollars: 0.0123,
  p95: 3200,
});

const line = (task: ScoreLine["task"], mean: number): ScoreLine => ({
  task,
  commit: "abc1234",
  cases: 34,
  runs: 2,
  suite: "full",
  route: "anthropic/small",
  prompt: task === "chat" ? "workbot/system@1" : null,
  mean,
  sd: 0.2,
  margin: 0.05,
  hard: 0,
  dollars: 0.07,
  p95: 4000,
  at: "2026-12-21T10:00:00.000Z",
});

describe("gate", () => {
  it("passes a run with no hard failure and every mean at the floor or above", () => {
    const result = gate([run("chat", [1, 1, 0.4, 0.4])], []);
    expect(result).toEqual({ pass: true, failures: [], warnings: [] });
  });

  it("fails on a hard failure even when the mean is high", () => {
    const scores = Array.from({ length: 20 }, (_, i) => (i === 3 ? 0 : 1));
    const result = gate([run("chat", scores, ["case-3"])], []);
    expect(result.pass).toBe(false);
    expect(result.failures).toEqual(['chat/case-3: Contains "secret".']);
  });

  it("fails a task whose mean is under the floor", () => {
    const result = gate(
      [run("chat", [1, 1, 1]), run("triage", [1, 0.5, 0.4])],
      [],
    );
    expect(FLOOR).toBe(0.7);
    expect(result.failures).toEqual(["triage: mean 0.63 is under 0.7."]);
  });

  it("warns on a drop below the task's last recorded run beyond the noise, and not within it", () => {
    // 10 scores of 0.8 and 0.9 alternating: mean 0.85, sd 0.05, so the
    // detectable change is 1.96 · 0.05 · √(2/10) ≈ 0.044.
    const scores = Array.from({ length: 10 }, (_, i) => (i % 2 ? 0.9 : 0.8));
    expect(detectable(0.05, 10)).toBeCloseTo(0.0438, 3);
    const board = [line("chat", 0.95), line("triage", 0.2), line("chat", 0.88)];

    // Against the last chat line, 0.88: 0.03 is noise.
    expect(gate([run("chat", scores)], board).warnings).toEqual([]);

    const dropped = gate([run("chat", scores)], [...board, line("chat", 0.95)]);
    expect(dropped.pass).toBe(true);
    expect(dropped.warnings).toEqual([
      "chat: mean 0.85 is 0.10 below the last recorded run (0.95 at abc1234), more than the 0.04 of noise.",
    ]);
  });
});

describe("the scoreboard", () => {
  it("writes one valid line per task, with the 95% margin", () => {
    const lines = linesOf([run("chat", [1, 0, 1, 0]), run("triage", [1, 1])], {
      commit: "f6584f5",
      runs: 2,
      smoke: true,
      route: () => "anthropic/small",
      prompt: "workbot/system@1",
      at: new Date("2026-12-21T10:00:00Z"),
    });
    expect(lines[0]).toEqual({
      task: "chat",
      commit: "f6584f5",
      cases: 4,
      runs: 2,
      suite: "smoke",
      route: "anthropic/small",
      prompt: "workbot/system@1",
      mean: 0.5,
      sd: 0.5,
      margin: 0.49,
      hard: 0,
      dollars: 0.0123,
      p95: 3200,
      at: "2026-12-21T10:00:00.000Z",
    });
    expect(lines[1].prompt).toBeNull();
    expect(margin(0.21, 68)).toBeCloseTo(0.0499, 3);
  });

  it("reads its lines back, and names a bad line", () => {
    const text = `${JSON.stringify(line("chat", 0.9))}\n\n${JSON.stringify(line("extract", 1))}\n`;
    expect(parseScoreboard(text).map((l) => l.task)).toEqual([
      "chat",
      "extract",
    ]);
    expect(() =>
      parseScoreboard(`${JSON.stringify({ ...line("chat", 0.9), mean: 2 })}\n`),
    ).toThrow(/line 1/);
  });
});

describe("report", () => {
  it("starts with the mark, has each task's cases and numbers, and ends with FAIL and the hard failures", () => {
    const runs = [run("chat", [1, 0, 1], ["case-1"])];
    const markdown = report(runs, gate(runs, []), { title: "smoke" });
    expect(markdown.startsWith(`${REPORT_MARK}\n\n## Eval: smoke`)).toBe(true);
    expect(markdown).toContain("| case-1 | knowledge | 0.00 | 0.00 |");
    expect(markdown).toContain(
      "Mean 0.67 (sd 0.47) over 3 answers; a change under 0.75 is noise at this size. Spent $0.0123, p95 3.2 s.",
    );
    expect(
      markdown
        .trimEnd()
        .endsWith(
          '**FAIL**\n- chat/case-1: Contains "secret".\n- chat: mean 0.67 is under 0.7.',
        ),
    ).toBe(true);
  });

  it("ends with PASS when the gate passes", () => {
    const runs = [run("extract", [1, 1])];
    expect(report(runs, gate(runs, []), { title: "full" }).trimEnd()).toMatch(
      /\*\*PASS\*\*: no hard failure, and every mean is at least 0.7.$/,
    );
  });
});

describe("pnpm eval's gate flags", () => {
  it("parses --gate, --record and --report", () => {
    expect(
      parseEvalArgs(["--smoke", "--gate", "--record", "--report", "out.md"]),
    ).toMatchObject({
      smoke: true,
      gate: true,
      record: true,
      report: "out.md",
    });
    expect(parseEvalArgs([])).toMatchObject({ gate: false, record: false });
    expect(() => parseEvalArgs(["--report", "out.txt"])).toThrow(/\.md/);
    expect(() => parseEvalArgs(["--report"])).toThrow(/needs a value/);
  });
});

describe("frameworkTotals", () => {
  it("reads the 3 totals rows of docs/frameworks.md", async () => {
    const totals = frameworkTotals(
      await readFile("docs/frameworks.md", "utf8"),
    );
    expect(totals.map((t) => t.framework)).toEqual([
      "langgraph",
      "claude",
      "openai",
    ]);
    expect(totals[2]).toEqual({
      framework: "openai",
      time: "54.1 s (10.8 s)",
      toolCalls: "56 (11)",
      dollars: "$0.0105 ($0.0021)",
      findings: "27 (5)",
    });
  });

  it("is empty without the table", () => {
    expect(frameworkTotals("# Nothing here\n")).toEqual([]);
  });
});
