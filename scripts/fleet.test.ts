import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import {
  board,
  briefOf,
  counts,
  decide,
  file,
  FleetState,
  fixBriefOf,
  issueOf,
  MAX_ATTEMPTS,
  mergeRound,
  parseTasks,
  pick,
  plan,
  problems,
  numbers,
  numbersReport,
  report,
  round,
  settle,
  verdictOf,
} from "./fleet.mjs";

const ROOT = join(import.meta.dirname, "..");

const task = (id: string, files: string, omit?: string) =>
  [
    `## ${id} Investigate: refuse private addresses`,
    "",
    ...[
      ["Goal", "Refuse a private address."],
      ["Acceptance criteria", "- [ ] 10.0.0.1 is refused"],
      ["Constraints", `- Changes only ${files}.\n- No new dependency.`],
      ["Related code and docs", "- `src/lib/tools/web.ts`: the guard"],
      ["Test", "`src/lib/investigate.test.ts`: expect a refusal"],
    ]
      .filter(([name]) => name !== omit)
      .flatMap(([name, text]) => [`**${name}**`, "", text, ""]),
  ].join("\n");

const BACKLOG = [
  "# Fleet tasks",
  "",
  task("F-01", "`src/lib/investigate.ts` and `src/lib/investigate.test.ts`"),
  task("F-02", "`src/lib/requests.ts`"),
].join("\n");

/** A fake GitHub CLI: records each call, and answers the 2 list calls. */
function fakeGh(labels: string[] = [], titles: string[] = []) {
  const calls: string[][] = [];
  const gh = (args: string[]) => {
    calls.push(args);
    if (args[0] === "label" && args[1] === "list") {
      return JSON.stringify(labels.map((name) => ({ name })));
    }
    if (args[0] === "issue" && args[1] === "list") {
      return JSON.stringify(titles.map((title) => ({ title })));
    }
    return "https://github.com/o/r/issues/1\n";
  };
  return { calls, gh };
}

const quiet = () => {};

describe("parseTasks", () => {
  it("reads each task's id, title, 5 fields and the files it changes", () => {
    const [first, second] = parseTasks(BACKLOG);
    expect(first.id).toBe("F-01");
    expect(first.title).toBe("Investigate: refuse private addresses");
    expect(Object.keys(first.fields)).toEqual([
      "Goal",
      "Acceptance criteria",
      "Constraints",
      "Related code and docs",
      "Test",
    ]);
    expect(first.files).toEqual([
      "src/lib/investigate.ts",
      "src/lib/investigate.test.ts",
    ]);
    expect(second.files).toEqual(["src/lib/requests.ts"]);
  });
});

describe("problems", () => {
  it("accepts a backlog with every field and no shared file", () => {
    expect(problems(parseTasks(BACKLOG))).toEqual([]);
  });

  it("names a missing field", () => {
    const tasks = parseTasks(task("F-01", "`a.ts`", "Test"));
    expect(problems(tasks)).toEqual(["F-01: no Test"]);
  });

  it("names 2 tasks that change the same file", () => {
    const tasks = parseTasks(
      [task("F-01", "`a.ts` and `b.ts`"), task("F-02", "`b.ts`")].join("\n"),
    );
    expect(problems(tasks)).toEqual(["F-02: changes b.ts, as F-01 does"]);
  });

  it("names a repeated id, a bad heading and a task with no files", () => {
    const tasks = parseTasks(
      [
        task("F-01", "`a.ts`"),
        task("F-01", "`b.ts`"),
        task("F-3", "`c.ts`"),
        task("F-04", "nothing"),
      ].join("\n"),
    );
    expect(problems(tasks)).toEqual([
      "F-01: the id repeats",
      '"F-3 Investigate: refuse private addresses": the heading isn\'t "F-NN <title>"',
      'F-04: no "- Changes only" line naming its files',
    ]);
  });
});

describe("issueOf", () => {
  it("titles the issue with the id and writes the fields as the form does", () => {
    const issue = issueOf(parseTasks(BACKLOG)[0]);
    expect(issue.title).toBe("F-01 Investigate: refuse private addresses");
    expect(issue.body).toMatch(/^### Goal\n\nRefuse a private address\./);
    expect(issue.body).toContain("### Test\n\n`src/lib/investigate.test.ts`");
  });
});

describe("file", () => {
  it("creates the label and one issue per task", () => {
    const { calls, gh } = fakeGh();
    expect(file(BACKLOG, { gh, log: quiet })).toHaveLength(2);
    expect(calls.filter((args) => args[1] === "create")).toEqual([
      expect.arrayContaining(["label", "create", "fleet"]),
      expect.arrayContaining([
        "--label",
        "fleet",
        "--title",
        "F-01 Investigate: refuse private addresses",
      ]),
      expect.arrayContaining([
        "--title",
        "F-02 Investigate: refuse private addresses",
      ]),
    ]);
  });

  it("skips a task already filed, and an existing label", () => {
    const { calls, gh } = fakeGh(
      ["fleet"],
      ["F-01 Investigate: refuse private addresses"],
    );
    expect(file(BACKLOG, { gh, log: quiet })).toEqual([
      "F-02 Investigate: refuse private addresses",
    ]);
    expect(calls.filter((args) => args[1] === "create")).toHaveLength(1);
  });

  it("creates nothing in a dry run", () => {
    const { calls, gh } = fakeGh();
    expect(file(BACKLOG, { dryRun: true, gh, log: quiet })).toHaveLength(2);
    expect(calls.filter((args) => args[1] === "create")).toEqual([]);
  });

  it("refuses a backlog with a problem before calling GitHub", () => {
    const { calls, gh } = fakeGh();
    const broken = [task("F-01", "`a.ts`"), task("F-02", "`a.ts`")].join("\n");
    expect(() => file(broken, { gh, log: quiet })).toThrow(
      "F-02: changes a.ts, as F-01 does",
    );
    expect(() => file("# nothing", { gh, log: quiet })).toThrow("no tasks");
    expect(calls).toEqual([]);
  });
});

describe("docs/fleet-tasks.md", () => {
  it("has 50 tasks, each with the 5 fields, and no 2 change the same file", () => {
    const tasks = parseTasks(
      readFileSync(join(ROOT, "docs/fleet-tasks.md"), "utf8"),
    );
    expect(tasks).toHaveLength(50);
    expect(problems(tasks)).toEqual([]);
  });
});

const NOW = Date.parse("2026-12-17T12:00:00Z");
const minutesAgo = (n: number) => new Date(NOW - n * 60_000).toISOString();
const issue = (number: number) => ({ number, title: `F-${number} Task` });
const ISSUES = [1, 2, 3, 4].map(issue);
const alive = (pid: number) => pid < 1000;

describe("briefOf", () => {
  const task = issue(140);

  it("gives a local agent its issue, branch, test-first, checks, commit and PR body", () => {
    const brief = briefOf(task, {
      lane: "local",
      sessionId: "11111111-1111-4111-8111-111111111111",
      version: "2.1.351",
    });
    expect(brief).toContain("gh issue view 140");
    expect(brief).toContain("on the branch fleet/140, made from day-22");
    expect(brief).toContain(
      "Write the test the issue names first. Run it and see it fail.",
    );
    expect(brief).toContain(
      "pnpm test <the test file>, pnpm lint, pnpm typecheck",
    );
    expect(brief).toContain('a last line "Closes #140"');
    expect(brief).toContain("git push -u origin fleet/140");
    expect(brief).toContain("gh pr create --base day-22 --head fleet/140");
    expect(brief).toContain(
      "Claude Code 2.1.351, haiku, local session 11111111-1111-4111-8111-111111111111",
    );
  });

  it("tells a cloud agent to install and branch itself, and not to open a PR", () => {
    const brief = briefOf(task, { lane: "cloud", version: "2.1.351" });
    expect(brief).toContain("pnpm install --frozen-lockfile");
    expect(brief).toContain("git switch -c fleet/140 origin/day-22");
    expect(brief).toContain("Don't open a pull request");
    expect(brief).toContain("claude/fleet-140");
    expect(brief).not.toContain("gh pr create");
  });
});

describe("board", () => {
  const snapshot = (extra: object) => ({
    issues: ISSUES,
    prs: [],
    branches: [],
    state: {},
    now: NOW,
    isAlive: alive,
    ...extra,
  });

  it("gives each task its state from GitHub and .fleet.json", () => {
    const rows = board(
      snapshot({
        prs: [
          {
            number: 9,
            headRefName: "fleet/1",
            state: "MERGED",
            statusCheckRollup: [],
          },
          {
            number: 10,
            headRefName: "claude/fleet-2",
            state: "OPEN",
            statusCheckRollup: [{ conclusion: "SUCCESS" }],
          },
        ],
        state: {
          "3": {
            lane: "local",
            startedAt: minutesAgo(12),
            attempts: 1,
            pid: 42,
          },
          "4": {
            lane: "cloud",
            startedAt: minutesAgo(31),
            attempts: 1,
            cloudUrl: "https://claude.ai/code/session_x",
          },
        },
      }),
    );
    expect(rows.map((r: { detail: string }) => r.detail)).toEqual([
      "merged",
      "pr #10, CI passing",
      "local, 12 min",
      "cloud, 31 min, no branch yet",
    ]);
    expect(counts(rows)).toBe("1 merged, 1 pr, 1 local, 1 cloud");
  });

  it("leaves out a closed issue with no pull request into the branch, so it is never queued", () => {
    const rows = board(
      snapshot({
        issues: [
          { ...issue(1), state: "CLOSED" },
          { ...issue(2), state: "CLOSED" },
          { ...issue(3), state: "OPEN" },
        ],
        prs: [
          {
            number: 9,
            headRefName: "fleet/2",
            state: "MERGED",
            statusCheckRollup: [],
          },
        ],
        // An old fleet's branch: a cloud row would open a pull request for it.
        branches: ["fleet/1"],
      }),
    );
    expect(rows.map((r: { head: string }) => r.head)).toEqual([
      "#2 F-2 Task",
      "#3 F-3 Task",
    ]);
    expect(plan(rows, { local: 2, cloud: 0 })).toEqual([
      { task: expect.objectContaining({ number: 3 }), lane: "local" },
    ]);
  });

  it("marks a local session that ended without a PR, and repeated failed starts, as failed", () => {
    const rows = board(
      snapshot({
        issues: [issue(1), issue(2), issue(3)],
        state: {
          "1": {
            lane: "local",
            startedAt: minutesAgo(5),
            attempts: 1,
            pid: 5000,
          },
          "2": {
            lane: "cloud",
            startedAt: minutesAgo(1),
            attempts: MAX_ATTEMPTS,
            error: "rate limited",
          },
          "3": {
            lane: "cloud",
            startedAt: minutesAgo(1),
            attempts: 1,
            error: "rate limited",
          },
        },
      }),
    );
    expect(rows.map((r: { state: string }) => r.state)).toEqual([
      "failed",
      "failed",
      "queued",
    ]);
    expect(rows[2].detail).toBe("queued, retry after: rate limited");
  });
});

describe("plan", () => {
  it("fills the local slots first, then the cloud ones", () => {
    const rows = board({
      issues: ISSUES,
      prs: [],
      branches: [],
      state: {
        "1": { lane: "local", startedAt: minutesAgo(1), attempts: 1, pid: 7 },
      },
      now: NOW,
      isAlive: alive,
    });
    expect(
      plan(rows, { local: 2, cloud: 1 }).map((s) => [s.task.number, s.lane]),
    ).toEqual([
      [2, "local"],
      [3, "cloud"],
    ]);
  });
});

describe("round", () => {
  function world() {
    const saved: Record<string, unknown>[] = [];
    let state: Record<string, unknown> = {};
    let failNext = true;
    const io = {
      snapshot: () => ({
        issues: [issue(1)],
        prs: [],
        branches: [] as string[],
        state: structuredClone(state),
        now: NOW,
        isAlive: alive,
      }),
      start: {
        local: async () => {
          if (failNext) {
            failNext = false;
            throw new Error("pnpm install failed");
          }
          return { pid: 7, sessionId: "11111111-1111-4111-8111-111111111111" };
        },
        cloud: async () => ({ cloudUrl: "https://claude.ai/code/session_y" }),
      },
      openPr: vi.fn(),
      save: (next: Record<string, unknown>) => {
        state = next;
        saved.push(structuredClone(next));
      },
      log: vi.fn(),
    };
    return { io, saved };
  }

  it("logs a failed start and retries it in the next round", async () => {
    const { io, saved } = world();
    const first = await round(io, { local: 1, cloud: 0 });
    expect(first[0].detail).toBe("queued, retry after: pnpm install failed");
    expect(io.log).toHaveBeenCalledWith(
      "Couldn't start #1 local (attempt 1): pnpm install failed",
    );
    const second = await round(io, { local: 1, cloud: 0 });
    expect(second[0].detail).toBe("local, 0 min");
    expect(FleetState.parse(saved[1])["1"]).toMatchObject({
      attempts: 2,
      pid: 7,
    });
  });

  it("opens the PR for a cloud agent's branch, with its session link", async () => {
    const { io } = world();
    io.snapshot = () => ({
      issues: [issue(1)],
      prs: [],
      branches: ["claude/fleet-1"],
      state: {
        "1": {
          lane: "cloud",
          startedAt: minutesAgo(20),
          attempts: 1,
          cloudUrl: "https://claude.ai/code/session_y",
        },
      },
      now: NOW,
      isAlive: alive,
    });
    await round(io, { local: 0, cloud: 1 });
    expect(io.openPr).toHaveBeenCalledWith(
      issue(1),
      "claude/fleet-1",
      expect.stringContaining("Closes #1"),
    );
    expect(io.openPr.mock.calls[0][2]).toContain(
      "Claude Code cloud, haiku: https://claude.ai/code/session_y",
    );
  });
});

describe("verdictOf", () => {
  it("reads the verdict only from the last line", () => {
    expect(verdictOf("Nothing found.\n\nVerdict: approve\n")).toBe("approve");
    expect(verdictOf("- a bug\nVerdict: request changes")).toBe(
      "request changes",
    );
    expect(verdictOf("Verdict: approve\nBut one more thing.")).toBeUndefined();
    expect(verdictOf("Verdict: approved")).toBeUndefined();
    expect(verdictOf("")).toBeUndefined();
  });
});

const passing = [{ conclusion: "SUCCESS" }];
const fleetPr = (
  number: number,
  issue: number,
  extra: Record<string, unknown> = {},
) => ({
  number,
  headRefName: `fleet/${issue}`,
  headRefOid: `sha${number}`,
  baseRefName: "day-22",
  state: "OPEN",
  statusCheckRollup: passing,
  labels: [] as { name: string }[],
  ...extra,
});

type Picked = { pr: { number: number }; issue: number };

describe("pick", () => {
  it("picks open fleet PRs into day-22 with passing CI and an unreviewed head, up to the batch", () => {
    const prs = [
      fleetPr(203, 3),
      fleetPr(201, 1),
      fleetPr(202, 2, { headRefOid: "seen" }),
      fleetPr(204, 4, { statusCheckRollup: [{ status: "IN_PROGRESS" }] }),
      fleetPr(205, 5, { statusCheckRollup: [{ conclusion: "FAILURE" }] }),
      fleetPr(206, 6, { labels: [{ name: "needs-person" }] }),
      fleetPr(207, 7, { baseRefName: "main" }),
      fleetPr(208, 8, { headRefName: "someone-else" }),
      fleetPr(209, 9, { headRefName: "claude/fleet-9" }),
    ];
    const state = {
      "2": {
        lane: "local",
        startedAt: minutesAgo(1),
        attempts: 1,
        reviewedSha: "seen",
      },
    };
    const { ready, failing } = pick(prs, state, 2);
    expect(ready.map((r: Picked) => [r.pr.number, r.issue])).toEqual([
      [201, 1],
      [203, 3],
    ]);
    expect(failing.map((r: Picked) => r.pr.number)).toEqual([205]);
    expect(pick(prs, state, 6).ready.map((r: Picked) => r.pr.number)).toEqual([
      201, 203, 209,
    ]);
  });

  it("makes a PR ready again when its head moves", () => {
    const state = {
      "1": {
        lane: "local",
        startedAt: minutesAgo(1),
        attempts: 1,
        reviewedSha: "old",
      },
    };
    expect(
      pick([fleetPr(201, 1, { headRefOid: "new" })], state, 6).ready,
    ).toHaveLength(1);
  });
});

describe("decide", () => {
  it("merges an approval, fixes a first request for changes, and leaves a second for a person", () => {
    expect(decide("approve", { fixes: 1 })).toBe("merge");
    expect(decide("request changes", undefined)).toBe("fix");
    expect(decide("request changes", { fixes: 1 })).toBe("person");
    expect(decide(undefined, undefined)).toBe("person");
  });
});

describe("fixBriefOf", () => {
  it("gives the review as the brief, on the PR's own branch", () => {
    const brief = fixBriefOf({
      pr: 200,
      issue: 147,
      branch: "claude/fleet-147",
      reason: "- src/a.ts:1 wrong\nVerdict: request changes",
    });
    expect(brief).toContain("pull request #200 for GitHub issue #147");
    expect(brief).toContain("- src/a.ts:1 wrong");
    expect(brief).toContain("git push origin claude/fleet-147");
    expect(brief).toContain("Don't open a pull request");
  });
});

describe("settle", () => {
  const merged = [1, 2, 3].map((issue) => ({ issue, sha: `m${issue}` }));

  it("reverts from the last merge back until the check passes, reopening each", async () => {
    const results = [false, false, true];
    const io = {
      check: vi.fn(async () => ({ ok: results.shift(), failing: "× a test" })),
      revert: vi.fn(),
      reopen: vi.fn(),
    };
    const result = await settle(merged, io);
    expect(result.ok).toBe(true);
    expect(io.revert.mock.calls.map(([m]) => m.issue)).toEqual([3, 2]);
    expect(io.reopen).toHaveBeenCalledWith(merged[2], "× a test");
    expect(io.check).toHaveBeenCalledTimes(3);
  });

  it("stops for a person after reverting the whole batch", async () => {
    const io = {
      check: vi.fn(async () => ({ ok: false, failing: "x" })),
      revert: vi.fn(),
      reopen: vi.fn(),
    };
    const result = await settle(merged, io);
    expect(result).toMatchObject({ ok: false });
    expect(result.reverted).toHaveLength(3);
    expect(io.check).toHaveBeenCalledTimes(4);
  });
});

describe("mergeRound", () => {
  function queue(
    reviews: Record<number, string>,
    state: Record<string, unknown> = {},
  ) {
    const prs = [
      fleetPr(201, 1),
      fleetPr(202, 2),
      fleetPr(203, 3),
      fleetPr(204, 4, { statusCheckRollup: [{ conclusion: "FAILURE" }] }),
    ];
    const saved: Record<string, unknown>[] = [];
    return {
      saved,
      io: {
        queueSnapshot: () => ({ prs, state: structuredClone(state) }),
        now: () => NOW,
        isAlive: alive,
        review: vi.fn(async (pr: { number: number }) => reviews[pr.number]),
        comment: vi.fn(),
        merge: vi.fn(async (pr: { number: number }) => `m${pr.number}`),
        fix: vi.fn<
          (
            pr: { number: number },
            issue: number,
            reason: string,
          ) => Promise<number>
        >(async () => 4242),
        label: vi.fn(),
        revert: vi.fn(),
        reopen: vi.fn(),
        check: vi.fn(async () => ({ ok: true })),
        save: (next: Record<string, unknown>) =>
          saved.push(structuredClone(next)),
        log: vi.fn(),
      },
    };
  }

  it("comments every review, merges the approved, fixes the rest, and records each head", async () => {
    const { io, saved } = queue({
      201: "Nothing found.\nVerdict: approve",
      202: "- bug\nVerdict: request changes",
      203: "Nothing found.\nVerdict: approve",
    });
    const result = await mergeRound(io, { batch: 6 });
    expect(result).toMatchObject({ reviewed: 3, merged: 2, ok: true });
    expect(io.comment).toHaveBeenCalledTimes(3);
    expect(io.merge.mock.calls.map(([pr]) => pr.number)).toEqual([201, 203]);
    expect(
      io.fix.mock.calls.map(([pr, , reason]) => [pr.number, reason]),
    ).toEqual([
      [204, "CI fails on this pull request."],
      [202, "- bug\nVerdict: request changes"],
    ]);
    expect(io.check).toHaveBeenCalledTimes(1);
    const state = FleetState.parse(saved.at(-1));
    expect(state["1"].reviewedSha).toBe("sha201");
    expect(state["2"]).toMatchObject({ fixes: 1, fixPid: 4242 });
  });

  it("leaves a second verdict against a PR for a person, and checks nothing when nothing merged", async () => {
    const { io } = queue(
      { 201: "Verdict: request changes" },
      {
        "1": { lane: "local", startedAt: minutesAgo(9), attempts: 1, fixes: 1 },
      },
    );
    await mergeRound(io, { batch: 1 });
    expect(io.label.mock.calls.map(([pr]) => pr.number)).toEqual([201]);
    expect(io.merge).not.toHaveBeenCalled();
    expect(io.check).not.toHaveBeenCalled();
  });

  it("leaves a PR for a person when its fix session ended without a push", async () => {
    const { io } = queue(
      {},
      {
        "1": {
          lane: "local",
          startedAt: minutesAgo(9),
          attempts: 1,
          fixes: 1,
          fixPid: 5000,
          reviewedSha: "sha201",
        },
        "2": {
          lane: "local",
          startedAt: minutesAgo(9),
          attempts: 1,
          reviewedSha: "sha202",
        },
        "3": {
          lane: "local",
          startedAt: minutesAgo(9),
          attempts: 1,
          reviewedSha: "sha203",
        },
        "4": {
          lane: "local",
          startedAt: minutesAgo(9),
          attempts: 1,
          reviewedSha: "sha204",
        },
      },
    );
    await mergeRound(io, { batch: 6 });
    expect(io.label.mock.calls.map(([pr]) => pr.number)).toEqual([201]);
    expect(io.review).not.toHaveBeenCalled();
  });

  it("marks what the check reverted", async () => {
    const { io, saved } = queue({
      201: "Verdict: approve",
      202: "Verdict: approve",
      203: "Verdict: approve",
    });
    const results = [false, true];
    io.check = vi.fn(async () => ({
      ok: results.shift() as boolean,
      failing: "× x",
    }));
    const result = await mergeRound(io, { batch: 6 });
    expect(result.reverted.map((m: { issue: number }) => m.issue)).toEqual([3]);
    expect(FleetState.parse(saved.at(-1))["3"].reverted).toBe(true);
  });
});

describe("report", () => {
  it("prints the board's counts and the run's totals", () => {
    const rows = board({
      issues: [issue(1), issue(2)],
      prs: [
        fleetPr(201, 1, { state: "MERGED" }),
        fleetPr(202, 2, { labels: [{ name: "needs-person" }] }),
      ],
      branches: [],
      state: {
        "2": {
          lane: "cloud",
          startedAt: minutesAgo(30),
          attempts: 1,
          fixes: 1,
        },
      },
      now: NOW,
      isAlive: alive,
    });
    expect(
      report(rows, {
        state: { "2": { fixes: 1 } },
        merged: 1,
        reverted: 0,
        checks: 1,
        minutes: 42,
      }),
    ).toBe(
      [
        "Fleet report: 1 merged, 1 person.",
        "1 merged by the queue, 0 reverted, 1 sent back for a fix, 1 left for a person.",
        "1 branch checks in 42 minutes.",
      ].join("\n"),
    );
  });
});

describe("numbers", () => {
  const issues = [1, 2, 3, 4].map((number) => ({
    number,
    createdAt: "2026-12-18T10:00:00Z",
  }));
  const merged = (n: number, issue: number, at: string) => ({
    number: n,
    headRefName: `fleet/${issue}`,
    mergedAt: `2026-12-18T${at}:00Z`,
  });

  it("counts a task once, at its last merge, and gives nearest-rank percentiles", () => {
    const n = numbers({
      issues,
      prs: [
        merged(11, 1, "11:00"),
        merged(12, 2, "11:30"),
        // Task 3 merged, was reverted, and merged again later.
        merged(13, 3, "11:10"),
        merged(23, 3, "12:00"),
        merged(14, 4, "13:00"),
        // Not a fleet branch, and an issue that isn't a fleet task.
        { number: 99, headRefName: "main", mergedAt: "2026-12-18T12:30:00Z" },
        merged(98, 7, "12:30"),
      ],
      reverts: 1,
    });
    expect(n).toEqual({
      merged: 4,
      hours: 2,
      perHour: 2,
      reverts: 1,
      median: 90,
      p90: 180,
    });
    expect(numbersReport(n)).toBe(
      [
        "4 tasks merged in 2 hours, 2 an hour.",
        "1 reverted.",
        "Brief to merge: median 90 minutes, p90 180 minutes.",
      ].join("\n"),
    );
  });
});
