import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { io } from "next/cache";
import { z } from "zod";

import {
  detectable,
  HEADER,
  type Eval,
  EVALS,
  noiseLine,
  row,
  stats,
  type Verdict,
} from "@/lib/eval";

/**
 * The gate and the scoreboard. `pnpm eval --gate` fails on a hard failure
 * (a case that failed a check in code) or a task's mean under FLOOR, and
 * warns when a mean fell below the task's last recorded run by more than the
 * detectable change. `--record` appends one line per task to SCOREBOARD;
 * `--report` writes the Markdown the pull request's comment carries.
 */

export const FLOOR = 0.7;
export const SCOREBOARD = "content/eval/scoreboard.jsonl";
/** The first line of the report, so CI finds and updates its one comment. */
export const REPORT_MARK = "<!-- workbot-eval -->";

/** One recorded run of one task. */
export const ScoreLine = z.object({
  task: z.enum(EVALS),
  commit: z.string().regex(/^[0-9a-f]{7,40}$/),
  cases: z.number().int().positive(),
  runs: z.number().int().positive(),
  suite: z.enum(["smoke", "full"]),
  /** The task's routes, in order, such as anthropic/small. */
  route: z.string().min(1),
  /** The chat's prompt version, where the chat answers; null elsewhere. */
  prompt: z.string().nullable(),
  mean: z.number().min(0).max(1),
  sd: z.number().min(0),
  /** The 95% margin of the mean, 1.96 · sd / √n. */
  margin: z.number().min(0),
  hard: z.number().int().min(0),
  dollars: z.number().min(0),
  /** Milliseconds; null with no calls. */
  p95: z.number().nullable(),
  at: z.iso.datetime(),
});
export type ScoreLine = z.infer<typeof ScoreLine>;

/** The 95% margin of a mean of n scores. */
export function margin(sd: number, n: number): number {
  return n === 0 ? 0 : (1.96 * sd) / Math.sqrt(n);
}

/** The scoreboard's lines, oldest first; a bad line throws with its number. */
export function parseScoreboard(text: string): ScoreLine[] {
  return text
    .split("\n")
    .map((line, i) => [line.trim(), i + 1] as const)
    .filter(([line]) => line)
    .map(([line, n]) => {
      const parsed = ScoreLine.safeParse(JSON.parse(line));
      if (!parsed.success) {
        throw new Error(
          `${SCOREBOARD} line ${n}: ${z.prettifyError(parsed.error)}`,
        );
      }
      return parsed.data;
    });
}

// Literal paths, so the build traces only these files into the server.
const FILES = {
  scoreboard: join(process.cwd(), "content", "eval", "scoreboard.jsonl"),
  frameworks: join(process.cwd(), "docs", "frameworks.md"),
  fleet: join(process.cwd(), "content", "eval", "fleet.json"),
};

const readOptional = async (path: string) => {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
};

/** The scoreboard on disk; empty when there's no file yet. */
export async function readScoreboard(): Promise<ScoreLine[]> {
  const text = await readOptional(FILES.scoreboard);
  return text ? parseScoreboard(text) : [];
}

/** One task's run: its cases with their verdicts, and what it cost. */
export type TaskRun = {
  task: Eval;
  cases: { id: string; kind: string; verdicts: Verdict[] }[];
  dollars: number;
  p95: number | null;
};

export type Gate = {
  pass: boolean;
  /** Why it failed: each hard failure, then each mean under FLOOR. */
  failures: string[];
  warnings: string[];
};

/** The gate over a run, against the scoreboard recorded before it. */
export function gate(runs: TaskRun[], board: ScoreLine[]): Gate {
  const failures: string[] = [];
  const warnings: string[] = [];
  for (const run of runs) {
    for (const c of run.cases) {
      for (const v of c.verdicts) {
        if (v.hard) failures.push(`${run.task}/${c.id}: ${v.reason}`);
      }
    }
  }
  for (const run of runs) {
    const scores = run.cases.flatMap((c) => c.verdicts.map((v) => v.score));
    const { mean, sd } = stats(scores);
    if (mean < FLOOR) {
      failures.push(`${run.task}: mean ${mean.toFixed(2)} is under ${FLOOR}.`);
    }
    const last = board.findLast((line) => line.task === run.task);
    const noise = detectable(sd, scores.length);
    if (last && last.mean - mean > noise) {
      warnings.push(
        `${run.task}: mean ${mean.toFixed(2)} is ${(last.mean - mean).toFixed(2)} below the last recorded run (${last.mean.toFixed(2)} at ${last.commit}), more than the ${noise.toFixed(2)} of noise.`,
      );
    }
  }
  return { pass: failures.length === 0, failures, warnings };
}

/** A run's scoreboard line for each task. */
export function linesOf(
  runs: TaskRun[],
  meta: {
    commit: string;
    runs: number;
    smoke: boolean;
    route: (task: Eval) => string;
    prompt: string;
    at: Date;
  },
): ScoreLine[] {
  return runs.map((run) => {
    const verdicts = run.cases.flatMap((c) => c.verdicts);
    const { mean, sd } = stats(verdicts.map((v) => v.score));
    return ScoreLine.parse({
      task: run.task,
      commit: meta.commit,
      cases: run.cases.length,
      runs: meta.runs,
      suite: meta.smoke ? "smoke" : "full",
      route: meta.route(run.task),
      prompt:
        run.task === "chat" || run.task === "security" ? meta.prompt : null,
      mean,
      sd,
      margin: margin(sd, verdicts.length),
      hard: verdicts.filter((v) => v.hard).length,
      dollars: run.dollars,
      p95: run.p95,
      at: meta.at.toISOString(),
    });
  });
}

const seconds = (ms: number | null) =>
  ms === null ? "—" : `${(ms / 1000).toFixed(1)} s`;

/**
 * The pull request comment: per task, its cases, then the mean, the noise,
 * the spend and the p95; then the warnings, and PASS or FAIL with the hard
 * failures last.
 */
export function report(
  runs: TaskRun[],
  result: Gate,
  meta: { title: string },
): string {
  const parts = [REPORT_MARK, `## Eval: ${meta.title}`];
  for (const run of runs) {
    const scores = run.cases.flatMap((c) => c.verdicts.map((v) => v.score));
    const { mean, sd } = stats(scores);
    parts.push(
      `### ${run.task}`,
      [HEADER, ...run.cases.map((c) => row(c, c.verdicts))].join("\n"),
      `Mean ${mean.toFixed(2)} (sd ${sd.toFixed(2)}) over ${scores.length} answers; ${noiseLine(scores)}. Spent $${run.dollars.toFixed(4)}, p95 ${seconds(run.p95)}.`,
    );
  }
  if (result.warnings.length) {
    parts.push(
      ["**Warnings**", ...result.warnings.map((w) => `- ${w}`)].join("\n"),
    );
  }
  parts.push(
    result.pass
      ? `**PASS**: no hard failure, and every mean is at least ${FLOOR}.`
      : ["**FAIL**", ...result.failures.map((f) => `- ${f}`)].join("\n"),
  );
  return parts.join("\n\n") + "\n";
}

/** The fleet's numbers, as node scripts/fleet.mjs report --json writes them. */
export const FleetNumbers = z.object({
  base: z.string(),
  merged: z.number().int().min(0),
  hours: z.number().min(0),
  perHour: z.number().min(0),
  reverts: z.number().int().min(0),
  median: z.number().min(0),
  p90: z.number().min(0),
  at: z.iso.datetime(),
});
export type FleetNumbers = z.infer<typeof FleetNumbers>;

/** One framework's totals row from the Day 23 comparison. */
export type FrameworkTotal = {
  framework: string;
  time: string;
  toolCalls: string;
  dollars: string;
  findings: string;
};

/**
 * The comparison's totals, read from docs/frameworks.md: the table's rows
 * whose first cell is "**<name> total (average)**", by its header's columns.
 */
export function frameworkTotals(markdown: string): FrameworkTotal[] {
  const cells = (line: string) =>
    line
      .trim()
      .replace(/^\||\|$/g, "")
      .split("|")
      .map((c) => c.trim());
  const lines = markdown.split("\n").filter((l) => l.trim().startsWith("|"));
  const header = lines.find((l) => cells(l)[0] === "Framework");
  if (!header) return [];
  const col = (name: string) => cells(header).indexOf(name);
  const at = {
    time: col("Time"),
    toolCalls: col("Tool calls"),
    dollars: col("Dollars"),
    findings: col("Findings"),
  };
  if (Object.values(at).some((i) => i === -1)) return [];
  return lines.flatMap((line) => {
    const c = cells(line);
    const name = /^\*\*(\S+) total \(average\)\*\*$/.exec(c[0])?.[1];
    return name
      ? [
          {
            framework: name,
            time: c[at.time],
            toolCalls: c[at.toolCalls],
            dollars: c[at.dollars],
            findings: c[at.findings],
          },
        ]
      : [];
  });
}

/** What /admin/evals shows from the repository's files. */
export async function readBoard(): Promise<{
  lines: ScoreLine[];
  frameworks: FrameworkTotal[];
  fleet: FleetNumbers | undefined;
}> {
  await io();
  const [board, frameworks, fleet] = await Promise.all([
    readOptional(FILES.scoreboard),
    readOptional(FILES.frameworks),
    readOptional(FILES.fleet),
  ]);
  return {
    lines: board ? parseScoreboard(board) : [],
    frameworks: frameworks ? frameworkTotals(frameworks) : [],
    fleet: fleet ? FleetNumbers.parse(JSON.parse(fleet)) : undefined,
  };
}
