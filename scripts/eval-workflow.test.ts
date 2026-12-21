import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// The Eval workflow runs the eval gate on pull requests that touch a prompt,
// a tool, a model, a knowledge document or an eval, and the full suite every
// night on main. The workflow is text, so these checks read it as text: the
// triggers, the fork guard, the secret, the gate's flags and the permissions.

const ROOT = join(import.meta.dirname, "..");
const workflow = readFileSync(join(ROOT, ".github/workflows/eval.yml"), "utf8");

// The text of one job: from its `  name:` line to the next job, or the end.
function job(name: string): string {
  const lines = workflow.split("\n");
  const start = lines.findIndex((line) => line === `  ${name}:`);
  if (start === -1) return "";
  const rest = lines.slice(start + 1);
  const next = rest.findIndex((line) => /^ {2}[\w-]+:\s*$/.test(line));
  return (next === -1 ? rest : rest.slice(0, next)).join("\n");
}

// The text under a top-level key such as `on:` or `jobs:`, up to the next one.
function topLevel(key: string): string {
  const lines = workflow.split("\n");
  const start = lines.findIndex((line) => line === `${key}:`);
  if (start === -1) return "";
  const rest = lines.slice(start + 1);
  const next = rest.findIndex((line) => /^[\w-]+:/.test(line));
  return (next === -1 ? rest : rest.slice(0, next)).join("\n");
}

const on = topLevel("on");
const smoke = job("smoke");
const nightly = job("nightly");

describe("Eval workflow", () => {
  it("is named Eval", () => {
    expect(workflow).toMatch(/^name: Eval$/m);
  });

  it("has the pull_request, schedule and workflow_dispatch triggers", () => {
    expect(on).toMatch(/^ {2}pull_request:/m);
    expect(on).toMatch(/^ {2}schedule:/m);
    expect(on).toMatch(/^ {4}- cron: "0 3 \* \* \*"$/m);
    expect(on).toMatch(/^ {2}workflow_dispatch:/m);
  });

  it("filters pull requests by path, with the scoreboard excluded", () => {
    const paths = on.slice(on.indexOf("paths:"));
    const entries = paths
      .split("\n")
      .slice(1)
      .filter((line) => /^ {6}- /.test(line))
      .map((line) =>
        line
          .replace(/^ {6}- /, "")
          .replace(/['"]/g, "")
          .trim(),
      );
    for (const path of [
      "src/lib/system-prompt.ts",
      "src/lib/prompts.ts",
      "src/lib/tools.ts",
      "src/lib/tools/**",
      "src/lib/knowledge*.ts",
      "src/lib/routing.ts",
      "src/lib/providers.ts",
      "src/lib/eval*.ts",
      "src/lib/scoreboard.ts",
      "src/lib/extract*.ts",
      "src/lib/intake.ts",
      "cli/eval.ts",
      "content/knowledge/**",
      "content/eval/**",
    ]) {
      expect(entries).toContain(path);
    }
    expect(entries).toContain("!content/eval/scoreboard.jsonl");
    expect(entries.indexOf("!content/eval/scoreboard.jsonl")).toBe(
      entries.indexOf("content/eval/**") + 1,
    );
  });

  it("cancels an older pull request run but never a nightly one", () => {
    expect(workflow).toMatch(
      /^concurrency:\n {2}group: eval-\$\{\{ github\.ref \}\}/m,
    );
    expect(workflow).toMatch(
      /cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}/,
    );
  });

  it("keeps the default token read-only", () => {
    const top = topLevel("permissions");
    expect(top).toMatch(/^ {2}contents: read$/m);
    expect(top).not.toMatch(/write/);
  });

  describe("smoke job", () => {
    it("runs only on pull_request from a branch of this repository", () => {
      expect(smoke).toMatch(/if: github\.event_name == 'pull_request'/);
      expect(smoke).toMatch(
        /github\.event\.pull_request\.head\.repo\.full_name == github\.repository/,
      );
    });

    it("has read access to contents and write access to pull requests", () => {
      expect(smoke).toMatch(
        /permissions:\n {6}contents: read\n {6}pull-requests: write/,
      );
    });

    it("installs Chromium for the extraction eval", () => {
      expect(smoke).toMatch(
        /pnpm exec playwright-core install --with-deps chromium/,
      );
    });

    it("runs the smoke subset with the gate and the report", () => {
      expect(smoke).toMatch(
        /pnpm eval --task all --smoke --gate --report eval-report\.md/,
      );
    });

    it("passes the key from the secret and an in-memory database", () => {
      expect(smoke).toMatch(
        /ANTHROPIC_API_KEY: \$\{\{ secrets\.ANTHROPIC_API_KEY \}\}/,
      );
      expect(smoke).toMatch(/DATABASE_URL: memory:\/\//);
    });

    it("posts the report even when the gate fails, then exits with the eval's code", () => {
      expect(smoke).toMatch(/if: always\(\)/);
      expect(smoke).toMatch(/<!-- workbot-eval -->/);
      expect(smoke).toMatch(/gh api/);
      expect(smoke).toMatch(/GH_TOKEN: \$\{\{ github\.token \}\}/);
      expect(smoke).toMatch(/exit "\$\{?eval_status/);
    });
  });

  describe("nightly job", () => {
    it("runs only on schedule and workflow_dispatch, on main", () => {
      expect(nightly).toMatch(
        /if: \(github\.event_name == 'schedule' \|\| github\.event_name == 'workflow_dispatch'\) && github\.ref == 'refs\/heads\/main'/,
      );
    });

    it("records the full suite with the same secret and database", () => {
      expect(nightly).toMatch(/pnpm eval --task all --record/);
      expect(nightly).toMatch(
        /ANTHROPIC_API_KEY: \$\{\{ secrets\.ANTHROPIC_API_KEY \}\}/,
      );
      expect(nightly).toMatch(/DATABASE_URL: memory:\/\//);
    });

    it("commits the scoreboard as github-actions[bot] and pushes to main", () => {
      expect(nightly).toMatch(/content\/eval\/scoreboard\.jsonl/);
      expect(nightly).toMatch(/user\.name "github-actions\[bot\]"/);
      expect(nightly).toMatch(
        /41898283\+github-actions\[bot\]@users\.noreply\.github\.com/,
      );
      expect(nightly).toMatch(/Record the nightly eval run/);
      expect(nightly).toMatch(/git push/);
    });

    it("has write access to contents, and only this job has it", () => {
      expect(nightly).toMatch(/permissions:\n {6}contents: write/);
      expect(smoke).not.toMatch(/contents: write/);
      expect(topLevel("permissions")).not.toMatch(/contents: write/);
    });
  });
});
