import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import {
  board,
  briefOf,
  counts,
  file,
  FleetState,
  issueOf,
  MAX_ATTEMPTS,
  parseTasks,
  plan,
  problems,
  round,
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
