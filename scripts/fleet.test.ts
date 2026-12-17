import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { file, issueOf, parseTasks, problems } from "./fleet.mjs";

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
