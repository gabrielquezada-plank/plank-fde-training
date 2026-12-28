// node scripts/fleet.mjs file <path> [--dry-run]: files each task in a fleet
// backlog (docs/fleet-tasks.md) as a GitHub issue labeled "fleet".
// node scripts/fleet.mjs dispatch --local <n> --cloud <n> [--once]: gives each
// queued issue an agent, local slots first, refilling them every 45 seconds.
// node scripts/fleet.mjs status: one row per task, and a count per state.
// node scripts/fleet.mjs merge --batch <n> [--no-eval]: reviews the ready
// pull requests into the fleet's branch, merges the approved ones, checks the branch and
// reverts until it passes.
// node scripts/fleet.mjs run: dispatch, merge and status every 2 minutes
// until every task is merged or left for a person, then a report.
// node scripts/fleet.mjs report [--json]: once the fleet has run, merges per
// hour, reverts, and the median and p90 of the time from brief to merge;
// --json also writes them to content/eval/fleet.json for /admin/evals.
// Every command but file takes --base <branch>, the branch the fleet merges
// into: day-22 by default.
//
// A task is a "## F-NN <title>" section with the 5 fields of the Task issue
// form. Its Constraints open with "- Changes only `a` and `b`.", the files it
// changes. Filing refuses a backlog where a field is missing, an id repeats, or
// 2 tasks change the same file, and skips a task already filed under its title.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { z } from "zod";

export const FIELDS = [
  "Goal",
  "Acceptance criteria",
  "Constraints",
  "Related code and docs",
  "Test",
];
export const LABEL = "fleet";

/**
 * @typedef {{ id: string, title: string, fields: Record<string, string>, files: string[] }} Task
 */

/** Splits a backlog into its tasks. Text before the first section is ignored. */
export function parseTasks(markdown) {
  return markdown
    .split(/^## /m)
    .slice(1)
    .map((section) => {
      const [heading, ...rest] = section.split("\n");
      const match = /^(F-\d{2}) (.+)$/.exec(heading.trim());
      const body = rest.join("\n");
      const fields = {};
      const parts = body.split(/^\*\*(.+?)\*\*\s*$/m);
      for (let i = 1; i < parts.length; i += 2) {
        fields[parts[i]] = parts[i + 1].trim();
      }
      const only = (fields.Constraints ?? "")
        .split("\n")
        .find((line) => line.startsWith("- Changes only"));
      const files = [...(only ?? "").matchAll(/`([^`]+)`/g)].map((m) => m[1]);
      return {
        id: match?.[1] ?? heading.trim(),
        title: match?.[2] ?? "",
        fields,
        files,
      };
    });
}

/** Every problem that stops the backlog from being filed, one line each. */
export function problems(tasks) {
  const found = [];
  const ids = new Set();
  const owners = new Map();
  for (const task of tasks) {
    if (!/^F-\d{2}$/.test(task.id) || !task.title) {
      found.push(`"${task.id}": the heading isn't "F-NN <title>"`);
    }
    if (ids.has(task.id)) found.push(`${task.id}: the id repeats`);
    ids.add(task.id);
    for (const field of FIELDS) {
      if (!task.fields[field]) found.push(`${task.id}: no ${field}`);
    }
    if (task.files.length === 0) {
      found.push(`${task.id}: no "- Changes only" line naming its files`);
    }
    for (const file of task.files) {
      const owner = owners.get(file);
      if (owner) found.push(`${task.id}: changes ${file}, as ${owner} does`);
      else owners.set(file, task.id);
    }
  }
  return found;
}

/** The issue's title and body, in the Task form's shape. */
export function issueOf(task) {
  return {
    title: `${task.id} ${task.title}`,
    body: FIELDS.map((field) => `### ${field}\n\n${task.fields[field]}`).join(
      "\n\n",
    ),
  };
}

const runGh = (args) =>
  execFileSync("gh", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });

/**
 * Files the backlog's tasks. `gh` runs the GitHub CLI and returns its output;
 * tests pass a fake. With dryRun, nothing is created. Returns the titles
 * filed (or, in a dry run, that would be).
 */
export function file(
  markdown,
  { dryRun = false, gh = runGh, log = console.log } = {},
) {
  const tasks = parseTasks(markdown);
  const found = problems(tasks);
  if (tasks.length === 0) found.push('no tasks: no "## F-NN <title>" sections');
  if (found.length > 0) {
    throw new Error(`The backlog can't be filed:\n${found.join("\n")}`);
  }
  const labels = JSON.parse(
    gh(["label", "list", "--limit", "200", "--json", "name"]),
  );
  const filed = new Set(
    JSON.parse(
      gh([
        "issue",
        "list",
        "--label",
        LABEL,
        "--state",
        "all",
        "--limit",
        "500",
        "--json",
        "title",
      ]),
    ).map((issue) => issue.title),
  );
  if (!labels.some((label) => label.name === LABEL)) {
    log(`${dryRun ? "Would create" : "Creating"} the "${LABEL}" label`);
    if (!dryRun) {
      gh([
        "label",
        "create",
        LABEL,
        "--color",
        "5319e7",
        "--description",
        "A task for the agent fleet",
      ]);
    }
  }
  const titles = [];
  for (const task of tasks) {
    const { title, body } = issueOf(task);
    if (filed.has(title)) {
      log(`Skip ${title} (already filed)`);
      continue;
    }
    titles.push(title);
    if (dryRun) {
      log(`Would file ${title} (${task.files.join(", ")})`);
    } else {
      const url = gh([
        "issue",
        "create",
        "--label",
        LABEL,
        "--title",
        title,
        "--body",
        body,
      ]);
      log(`Filed ${title}: ${url.trim()}`);
    }
  }
  return titles;
}

// ---- dispatch and status ------------------------------------------------
//
// The fleet's state is on GitHub (the fleet issues, and the pull requests
// into BASE) plus .fleet.json, git-ignored, with each task's lane, process id
// or cloud link, start time and attempts. Agents run on the Claude Code
// subscription, never the API key.

/** The branch the fleet merges into; --base sets another, such as day-25. */
let BASE = "day-22";
const MODEL = "haiku";
const STATE_FILE = ".fleet.json";
/** The fleet's numbers for /admin/evals, written by report --json. */
const FLEET_JSON = "content/eval/fleet.json";
export const MAX_ATTEMPTS = 3;
const CLOUD_TIMEOUT_MINUTES = 120;
const PERSON_LABEL = "needs-person";
/** What a local agent may run: its own branch's work and nothing else. */
const LOCAL_TOOLS = [
  "Read",
  "Edit",
  "Write",
  "Glob",
  "Grep",
  "Bash(pnpm test:*)",
  "Bash(pnpm lint)",
  "Bash(pnpm typecheck)",
  "Bash(pnpm exec vitest:*)",
  "Bash(pnpm exec prettier:*)",
  "Bash(git status:*)",
  "Bash(git diff:*)",
  "Bash(git log:*)",
  "Bash(git add:*)",
  "Bash(git commit:*)",
  "Bash(gh issue view:*)",
  "Bash(gh pr create:*)",
  "Bash(gh pr view:*)",
];

const Entry = z.object({
  lane: z.enum(["local", "cloud"]),
  startedAt: z.iso.datetime(),
  attempts: z.number().int().min(1),
  pid: z.number().int().optional(),
  sessionId: z.uuid().optional(),
  cloudUrl: z.url().optional(),
  error: z.string().optional(),
  reviewedSha: z.string().optional(),
  fixes: z.number().int().min(0).optional(),
  fixPid: z.number().int().optional(),
  reverted: z.boolean().optional(),
});
export const FleetState = z.record(z.string().regex(/^\d+$/), Entry);

/** The branch names an issue's agent may push: its own, or a cloud fallback. */
function isBranchOf(name, number) {
  return name === `fleet/${number}` || name === `claude/fleet-${number}`;
}

/** The brief an agent gets, local or cloud. */
export function briefOf(task, { lane, sessionId = "", version }) {
  const n = task.number;
  const branch = `fleet/${n}`;
  return [
    `You are one agent of a fleet, working GitHub issue #${n}, "${task.title}", in this repository, alone and without asking questions.`,
    `Read the issue first: gh issue view ${n}. Its "Changes only" line lists the only files you may change.`,
    lane === "local"
      ? `You are on the branch ${branch}, made from ${BASE}, with dependencies installed.`
      : `Run pnpm install --frozen-lockfile, then make the branch: git fetch origin ${BASE} && git switch -c ${branch} origin/${BASE}.`,
    "1. Write the test the issue names first. Run it and see it fail.",
    "2. Make the change, so the test passes and every acceptance criterion holds.",
    "3. Run the checks and fix until all pass: pnpm test <the test file>, pnpm lint, pnpm typecheck.",
    `4. Make one commit: a subject that says what changed, a body that says why, and a last line "Closes #${n}". Push it: git push -u origin ${branch}.`,
    lane === "local"
      ? `5. Open the pull request: gh pr create --base ${BASE} --head ${branch} --title "${task.title}" with a body in 4 sections: "## Brief" with "Closes #${n}"; "## Plan" with your plan in a few bullets; "## Session" with "Claude Code ${version}, ${MODEL}, local session ${sessionId}"; "## Checks" with each check you ran and its result.`
      : `5. Don't open a pull request: the dispatcher opens it when your branch appears. If the push to ${branch} is refused, push to claude/fleet-${n} instead.`,
    "Rules: change no file outside the issue's list, add no dependency, never read .env or .env.local, and never merge, rebase or push any other branch.",
  ].join("\n");
}

/** The pull request body the dispatcher writes for a cloud agent's branch. */
function cloudPrBody(task, entry) {
  return [
    `## Brief\n\nCloses #${task.number}`,
    "## Plan\n\nThe agent's plan is in its session.",
    `## Session\n\nClaude Code cloud, ${MODEL}: ${entry.cloudUrl}`,
    "## Checks\n\nCI runs `pnpm check` on this pull request.",
  ].join("\n\n");
}

function ciOf(pr) {
  const checks = pr.statusCheckRollup ?? [];
  if (checks.length === 0) return "no checks";
  const states = checks.map((c) => c.conclusion || c.state || c.status);
  if (states.some((s) => /FAIL|ERROR|CANCEL/i.test(s))) return "failing";
  if (states.every((s) => /SUCCESS|NEUTRAL|SKIP/i.test(s))) return "passing";
  return "pending";
}

/**
 * One task's row: its state (queued, local, cloud, pr, merged or failed) and
 * the detail the board prints beside it.
 */
function rowOf(task, { pr, branch, entry, now, isAlive }) {
  const head = `#${task.number} ${task.title}`;
  const row = (state, detail = state) => ({ task, head, state, detail });
  if (pr?.state === "MERGED") {
    return entry?.reverted
      ? row("reverted", `pr #${pr.number} merged, then reverted`)
      : row("merged");
  }
  if (pr?.state === "OPEN") {
    if (pr.labels?.some((label) => label.name === PERSON_LABEL)) {
      return row("person", `pr #${pr.number}, left for a person`);
    }
    if (entry?.fixPid !== undefined && isAlive(entry.fixPid)) {
      return row("fixing", `pr #${pr.number}, fixing`);
    }
    return row("pr", `pr #${pr.number}, CI ${ciOf(pr)}`);
  }
  if (pr) return row("failed", `pr #${pr.number} closed`);
  if (!entry) return row("queued");
  const started = entry.pid !== undefined || entry.cloudUrl !== undefined;
  if (!started) {
    return entry.attempts >= MAX_ATTEMPTS
      ? row("failed", `failed to start ${entry.attempts} times: ${entry.error}`)
      : row("queued", `queued, retry after: ${entry.error}`);
  }
  const minutes = Math.floor((now - Date.parse(entry.startedAt)) / 60_000);
  if (entry.lane === "local") {
    return isAlive(entry.pid)
      ? row("local", `local, ${minutes} min`)
      : row("failed", "local session ended without a pull request");
  }
  if (!branch && minutes > CLOUD_TIMEOUT_MINUTES) {
    return row("failed", `cloud, no branch after ${minutes} min`);
  }
  return row(
    "cloud",
    `cloud, ${minutes} min, ${branch ? `branch ${branch}` : "no branch yet"}`,
  );
}

/** Which queued tasks start this round, and in which lane: local first. */
export function plan(rows, slots) {
  const free = {
    local: slots.local - rows.filter((r) => r.state === "local").length,
    cloud: slots.cloud - rows.filter((r) => r.state === "cloud").length,
  };
  const starts = [];
  for (const r of rows.filter((r) => r.state === "queued")) {
    const lane =
      free.local > 0 ? "local" : free.cloud > 0 ? "cloud" : undefined;
    if (!lane) break;
    free[lane] -= 1;
    starts.push({ task: r.task, lane });
  }
  return starts;
}

/** Every task's row, from GitHub's issues, pull requests and branches. */
export function board({ issues, prs, branches, state, now, isAlive }) {
  return (
    issues
      .slice()
      .sort((a, b) => a.number - b.number)
      .map((task) => ({
        task,
        pr: prs.find((p) => isBranchOf(p.headRefName, task.number)),
      }))
      // A closed issue with no pull request into BASE is another fleet's (or
      // was closed by hand): never queue it, never open a PR for its branch.
      .filter(({ task, pr }) => task.state !== "CLOSED" || pr)
      .map(({ task, pr }) => {
        const branch = branches.find((b) => isBranchOf(b, task.number));
        return rowOf(task, {
          pr,
          branch,
          entry: state[String(task.number)],
          now,
          isAlive,
        });
      })
  );
}

/** The board's last line: a count per state, in a fixed order. */
export function counts(rows) {
  return [
    "merged",
    "reverted",
    "person",
    "fixing",
    "pr",
    "local",
    "cloud",
    "queued",
    "failed",
  ]
    .map((s) => [rows.filter((r) => r.state === s).length, s])
    .filter(([n]) => n > 0)
    .map(([n, s]) => `${n} ${s}`)
    .join(", ");
}

/**
 * One pass of the dispatcher: open pull requests for cloud branches that
 * appeared, then start agents in the free slots. A start that throws is
 * recorded and retried next round, up to MAX_ATTEMPTS. Returns the rows.
 */
export async function round(io, slots) {
  const snapshot = io.snapshot();
  const { state } = snapshot;
  let rows = board(snapshot);
  for (const r of rows) {
    const entry = state[String(r.task.number)];
    const branch = snapshot.branches.find((b) => isBranchOf(b, r.task.number));
    if (r.state !== "cloud" || !branch) continue;
    try {
      io.openPr(r.task, branch, cloudPrBody(r.task, entry));
      io.log(`Opened a pull request for #${r.task.number} from ${branch}`);
    } catch (error) {
      io.log(`Couldn't open a pull request for #${r.task.number}: ${error}`);
    }
  }
  for (const { task, lane } of plan(rows, slots)) {
    const key = String(task.number);
    const attempts = (state[key]?.attempts ?? 0) + 1;
    const startedAt = new Date(snapshot.now).toISOString();
    try {
      const started = await io.start[lane](task);
      state[key] = { lane, startedAt, attempts, ...started };
      io.log(`Started #${task.number} ${lane}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      state[key] = { lane, startedAt, attempts, error: message };
      io.log(
        `Couldn't start #${task.number} ${lane} (attempt ${attempts}): ${message}`,
      );
    }
  }
  io.save(state);
  rows = board({ ...snapshot, state });
  return rows;
}

// ---- the review and merge queue -----------------------------------------

/** The verdict a review ends with, or undefined when its last line isn't one. */
export function verdictOf(review) {
  const last = review.trimEnd().split("\n").at(-1)?.trim();
  if (last === "Verdict: approve") return "approve";
  if (last === "Verdict: request changes") return "request changes";
  return undefined;
}

const issueOfBranch = (name) =>
  Number(/^(?:fleet\/|claude\/fleet-)(\d+)$/.exec(name)?.[1]) || undefined;

/**
 * The fleet pull requests the queue acts on this round, oldest first: open
 * into BASE, not left for a person, and with a head it hasn't handled. Ready
 * ones passed CI (up to `batch`); failing ones get a fix session.
 */
export function pick(prs, state, batch) {
  const fresh = prs
    .filter(
      (pr) =>
        pr.state === "OPEN" &&
        pr.baseRefName === BASE &&
        issueOfBranch(pr.headRefName) !== undefined &&
        !pr.labels?.some((label) => label.name === PERSON_LABEL),
    )
    .map((pr) => ({ pr, issue: issueOfBranch(pr.headRefName) }))
    .filter(({ pr, issue }) => state[issue]?.reviewedSha !== pr.headRefOid)
    .sort((a, b) => a.pr.number - b.pr.number);
  return {
    ready: fresh.filter(({ pr }) => ciOf(pr) === "passing").slice(0, batch),
    failing: fresh.filter(({ pr }) => ciOf(pr) === "failing"),
  };
}

/** What follows a verdict: merge, one fix session, or a person. */
export function decide(verdict, entry) {
  if (verdict === "approve") return "merge";
  if (verdict === "request changes" && (entry?.fixes ?? 0) === 0) return "fix";
  return "person";
}

/** The brief of a session that fixes a pull request after a review or CI. */
export function fixBriefOf({ pr, issue, branch, reason }) {
  return [
    `You are fixing pull request #${pr} for GitHub issue #${issue} in this repository, alone and without asking questions. You are on its branch, ${branch}, with dependencies installed.`,
    `Read the issue first: gh issue view ${issue} --json body --jq .body. Its "Changes only" line lists the only files you may change.`,
    "Why it came back:",
    reason,
    "1. Fix each Critical and Important item, or the failing check. Leave Minor items unless the fix is one line.",
    "2. Run the checks and fix until all pass: pnpm test <the test file>, pnpm lint, pnpm typecheck.",
    `3. Make one commit that says what it fixed and why, and push it: git push origin ${branch}. Don't open a pull request: it exists.`,
    "Rules: change no file outside the issue's list, add no dependency, never read .env or .env.local, and never merge, rebase or push any other branch.",
  ].join("\n");
}

/**
 * Checks the branch after a batch. While it fails, reverts the batch's
 * merges from the last one back, reopening each reverted issue with the
 * failing lines, and checks again. Returns whether it passed in the end and
 * what was reverted.
 */
export async function settle(merged, io) {
  const reverted = [];
  let result = await io.check();
  while (!result.ok && reverted.length < merged.length) {
    const last = merged[merged.length - 1 - reverted.length];
    await io.revert(last);
    await io.reopen(last, result.failing);
    reverted.push(last);
    result = await io.check();
  }
  return { ok: result.ok, reverted };
}

/**
 * One pass of the merge queue: fix sessions for failing CI, then the ready
 * batch reviewed in parallel, each review commented, the approved merged one
 * at a time, and the branch settled. A second verdict against a pull request,
 * or a review without a verdict, leaves it for a person.
 */
export async function mergeRound(io, { batch }) {
  const { prs, state } = io.queueSnapshot();
  const entryOf = (issue) =>
    (state[String(issue)] ??= {
      lane: "local",
      startedAt: new Date(io.now()).toISOString(),
      attempts: 1,
    });
  // A fix session that ended without pushing leaves its head as reviewed:
  // nothing would ever pick it again, so it goes to a person.
  for (const pr of prs) {
    const entry = state[String(issueOfBranch(pr.headRefName))];
    if (
      entry?.fixPid !== undefined &&
      !io.isAlive(entry.fixPid) &&
      entry.reviewedSha === pr.headRefOid &&
      !pr.labels?.some((label) => label.name === PERSON_LABEL)
    ) {
      delete entry.fixPid;
      pr.labels = [...(pr.labels ?? []), { name: PERSON_LABEL }];
      await io.label(pr);
      io.log(
        `#${pr.number}: its fix session ended without a push: left for a person`,
      );
      io.save(state);
    }
  }
  const { ready, failing } = pick(prs, state, batch);
  for (const { pr, issue } of failing) {
    const entry = entryOf(issue);
    entry.reviewedSha = pr.headRefOid;
    if ((entry.fixes ?? 0) > 0) {
      await io.label(pr);
      io.log(`#${pr.number} fails CI after a fix: left for a person`);
    } else {
      entry.fixes = 1;
      entry.fixPid = await io.fix(pr, issue, "CI fails on this pull request.");
      io.log(`#${pr.number} fails CI: started a fix session`);
    }
    io.save(state);
  }
  const reviews = await Promise.all(ready.map(({ pr }) => io.review(pr)));
  const merged = [];
  for (const [i, { pr, issue }] of ready.entries()) {
    const entry = entryOf(issue);
    entry.reviewedSha = pr.headRefOid;
    await io.comment(pr, reviews[i]);
    const action = decide(verdictOf(reviews[i]), entry);
    if (action === "merge") {
      try {
        merged.push({ pr, issue, sha: await io.merge(pr) });
        io.log(`Merged #${pr.number}`);
      } catch (error) {
        delete entry.reviewedSha;
        io.log(`Couldn't merge #${pr.number}, retrying next round: ${error}`);
      }
    } else if (action === "fix") {
      entry.fixes = 1;
      entry.fixPid = await io.fix(pr, issue, reviews[i]);
      io.log(`#${pr.number}: changes requested, started a fix session`);
    } else {
      await io.label(pr);
      io.log(`#${pr.number}: left for a person`);
    }
    io.save(state);
  }
  const settled = merged.length
    ? await settle(merged, io)
    : { ok: true, reverted: [] };
  for (const { issue } of settled.reverted) entryOf(issue).reverted = true;
  io.save(state);
  return { reviewed: ready.length, merged: merged.length, ...settled };
}

/** The report at the end of a run: the board's counts and the run's totals. */
export function report(rows, totals) {
  const fixed = Object.values(totals.state).filter((e) => e.fixes).length;
  return [
    `Fleet report: ${counts(rows)}.`,
    `${totals.merged} merged by the queue, ${totals.reverted} reverted, ${fixed} sent back for a fix, ${rows.filter((r) => r.state === "person").length} left for a person.`,
    `${totals.checks} branch checks in ${totals.minutes} minutes.`,
  ].join("\n");
}

/**
 * The fleet's numbers once it has run. A task counts once, at its last
 * merged pull request (a reverted task merges twice). Brief to merge runs
 * from the issue's creation; percentiles are nearest-rank: the smallest
 * value with at least p% of the values at or below it.
 */
export function numbers({ issues, prs, reverts }) {
  const created = new Map(
    issues.map((issue) => [issue.number, Date.parse(issue.createdAt)]),
  );
  const merged = new Map();
  for (const pr of prs) {
    const issue = issueOfBranch(pr.headRefName);
    if (!pr.mergedAt || !created.has(issue)) continue;
    const at = Date.parse(pr.mergedAt);
    if (!(merged.get(issue) >= at)) merged.set(issue, at);
  }
  const times = [...merged.values()].sort((a, b) => a - b);
  const hours = (times.at(-1) - times[0]) / 3_600_000;
  const minutes = [...merged]
    .map(([issue, at]) => (at - created.get(issue)) / 60_000)
    .sort((a, b) => a - b);
  const rank = (p) =>
    minutes[Math.max(0, Math.ceil((p / 100) * minutes.length) - 1)];
  return {
    merged: merged.size,
    hours,
    perHour: hours > 0 ? merged.size / hours : merged.size,
    reverts,
    median: rank(50),
    p90: rank(90),
  };
}

export function numbersReport(n) {
  const round = (x) => Math.round(x * 10) / 10;
  return [
    `${n.merged} tasks merged in ${round(n.hours)} hours, ${round(n.perHour)} an hour.`,
    `${n.reverts} reverted.`,
    `Brief to merge: median ${Math.round(n.median)} minutes, p90 ${Math.round(n.p90)} minutes.`,
  ].join("\n");
}

// ---- the real world: gh, git, worktrees and claude ----------------------

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const FLEET_DIR = join(ROOT, "..", "workbot-fleet");

const run = (cmd, args, options = {}) =>
  execFileSync(cmd, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    cwd: ROOT,
    ...options,
  });

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function readState() {
  const path = join(ROOT, STATE_FILE);
  return existsSync(path)
    ? FleetState.parse(JSON.parse(readFileSync(path, "utf8")))
    : {};
}

function snapshot() {
  const issues = JSON.parse(
    runGh([
      "issue",
      "list",
      "--label",
      LABEL,
      "--state",
      "all",
      "--limit",
      "500",
      "--json",
      "number,title,state",
    ]),
  );
  const prs = JSON.parse(
    runGh([
      "pr",
      "list",
      "--base",
      BASE,
      "--state",
      "all",
      "--limit",
      "500",
      "--json",
      "number,headRefName,headRefOid,baseRefName,state,statusCheckRollup,labels",
    ]),
  );
  const branches = run("git", ["ls-remote", "--heads", "origin"])
    .split("\n")
    .map((line) => line.split("refs/heads/")[1])
    .filter(Boolean);
  return {
    issues,
    prs,
    branches,
    state: readState(),
    now: Date.now(),
    isAlive,
  };
}

/** Creates BASE from main on GitHub when it isn't there yet: agents branch from it. */
function ensureBase(log) {
  if (run("git", ["ls-remote", "--heads", "origin", BASE]).trim()) return;
  run("git", ["fetch", "-q", "origin", "main"]);
  run("git", ["push", "-q", "origin", `origin/main:refs/heads/${BASE}`]);
  log(`Created ${BASE} from main`);
}

/** A worktree for `branch` from `from`, with its own dependencies. */
function worktree(issue, branch, from) {
  const dir = join(FLEET_DIR, String(issue));
  mkdirSync(join(FLEET_DIR, "logs"), { recursive: true });
  if (existsSync(dir)) run("git", ["worktree", "remove", "--force", dir]);
  run("git", ["fetch", "-q", "origin", from]);
  run("git", ["worktree", "add", "-q", "-B", branch, dir, `origin/${from}`]);
  run("pnpm", ["install", "--frozen-lockfile", "--silent"], { cwd: dir });
  return dir;
}

/**
 * A detached `claude -p` session in `dir` on Haiku, which may push `branch`
 * and no other. Its output goes to ../workbot-fleet/logs/<issue>.log.
 */
function spawnAgent({ dir, issue, branch, prompt, sessionId = randomUUID() }) {
  const out = openSync(join(FLEET_DIR, "logs", `${issue}.log`), "a");
  const child = spawn(
    "claude",
    [
      "-p",
      prompt,
      "--model",
      MODEL,
      "--session-id",
      sessionId,
      "--permission-mode",
      "acceptEdits",
      "--allowedTools",
      ...LOCAL_TOOLS,
      // Exact, so the agent can push its own branch and no other.
      `Bash(git push -u origin ${branch})`,
      `Bash(git push origin ${branch})`,
      "--strict-mcp-config",
      "--mcp-config",
      '{"mcpServers":{}}',
    ],
    { cwd: dir, detached: true, stdio: ["ignore", out, out] },
  );
  child.unref();
  if (!child.pid) throw new Error("claude didn't start");
  return { pid: child.pid, sessionId };
}

function startLocal(version) {
  return async (task) => {
    const branch = `fleet/${task.number}`;
    const dir = worktree(task.number, branch, BASE);
    const sessionId = randomUUID();
    const prompt = briefOf(task, { lane: "local", sessionId, version });
    return spawnAgent({ dir, issue: task.number, branch, prompt, sessionId });
  };
}

const SESSION_URL = /https:\/\/claude\.ai\/code\/[\w-]+/;

function startCloud(version) {
  return (task) =>
    new Promise((resolve, reject) => {
      const args = [
        "--cloud",
        briefOf(task, { lane: "cloud", version }),
        "--model",
        MODEL,
      ];
      // claude --cloud wants a terminal: script gives it one. Its input is
      // /dev/null, since macOS's script refuses the pipe Node gives it.
      const quoted = ["claude", ...args]
        .map((a) => `'${a.replaceAll("'", "'\\''")}'`)
        .join(" ");
      const options = { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] };
      const child =
        process.platform === "darwin"
          ? spawn("script", ["-q", "/dev/null", "claude", ...args], options)
          : spawn("script", ["-q", "-c", quoted, "/dev/null"], options);
      let output = "";
      const done = (error, url) => {
        clearTimeout(timer);
        child.kill();
        if (url) resolve({ cloudUrl: url });
        else reject(error);
      };
      const timer = setTimeout(
        () =>
          done(new Error(`no session link after 2 min: ${output.slice(-200)}`)),
        120_000,
      );
      const read = (chunk) => {
        output += chunk;
        const url = SESSION_URL.exec(output)?.[0];
        if (url) done(undefined, url);
      };
      child.stdout.on("data", read);
      child.stderr.on("data", read);
      child.on("exit", (code) =>
        done(new Error(`claude --cloud exited ${code}: ${output.slice(-200)}`)),
      );
    });
}

function openPr(task, branch, body) {
  runGh([
    "pr",
    "create",
    "--base",
    BASE,
    "--head",
    branch,
    "--title",
    task.title,
    "--body",
    body,
  ]);
}

/** The checkout the queue checks BASE in; a function, as --base sets BASE. */
const checkDir = () => join(FLEET_DIR, BASE);
const CHECK_LOGS = join(ROOT, ".fleet", "checks");

/** The tools a review session may use: read the code, the PR and its issue. */
const REVIEW_TOOLS = [
  "Agent",
  "Read",
  "Glob",
  "Grep",
  "Bash(gh pr view:*)",
  "Bash(gh pr diff:*)",
  "Bash(gh issue view:*)",
  "Bash(git diff:*)",
  "Bash(git log:*)",
  "Bash(git show:*)",
];

/** Runs `/pr-review <n> haiku` in a fresh session and returns its review. */
function review(pr) {
  return new Promise((resolve) => {
    const child = spawn(
      "claude",
      [
        "-p",
        `/pr-review ${pr.number} ${MODEL}`,
        "--model",
        MODEL,
        "--allowedTools",
        ...REVIEW_TOOLS,
        "--strict-mcp-config",
        "--mcp-config",
        '{"mcpServers":{}}',
      ],
      { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] },
    );
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    const timer = setTimeout(() => child.kill(), 20 * 60_000);
    child.on("exit", () => {
      clearTimeout(timer);
      resolve(output.trim() || "The review session printed nothing.");
    });
  });
}

/** Squash-merges a fleet PR into BASE with its agent's first commit message. */
function merge(pr) {
  const view = JSON.parse(
    runGh(["pr", "view", String(pr.number), "--json", "baseRefName,commits"]),
  );
  if (view.baseRefName !== BASE) {
    throw new Error(`#${pr.number} targets ${view.baseRefName}, not ${BASE}`);
  }
  const [first] = view.commits;
  runGh([
    "pr",
    "merge",
    String(pr.number),
    "--squash",
    "--match-head-commit",
    pr.headRefOid,
    "--subject",
    first.messageHeadline,
    "--body",
    first.messageBody,
  ]);
  const sha = JSON.parse(
    runGh(["pr", "view", String(pr.number), "--json", "mergeCommit"]),
  ).mergeCommit.oid;
  // GitHub acts on "Closes #n" only for the default branch, not BASE.
  const issue = issueOfBranch(pr.headRefName);
  runGh([
    "issue",
    "close",
    String(issue),
    "--comment",
    `Merged into ${BASE} in #${pr.number}.`,
  ]);
  return sha;
}

/** A detached checkout of BASE as it is on GitHub now, for checks and reverts. */
function checkout() {
  run("git", ["fetch", "-q", "origin", BASE]);
  if (!existsSync(checkDir())) {
    run("git", [
      "worktree",
      "add",
      "-q",
      "--detach",
      checkDir(),
      `origin/${BASE}`,
    ]);
  }
  run("git", ["checkout", "-q", "--detach", `origin/${BASE}`], {
    cwd: checkDir(),
  });
}

/** The branch check: pnpm check, then the smoke gate unless skipped. */
function checker({ evalCases }) {
  let n = 0;
  return () => {
    n += 1;
    checkout();
    mkdirSync(CHECK_LOGS, { recursive: true });
    const path = join(
      CHECK_LOGS,
      `${new Date().toISOString().replaceAll(":", "-")}-${n}.log`,
    );
    const steps = [
      ["pnpm", ["install", "--frozen-lockfile", "--silent"]],
      ["pnpm", ["check"]],
      ...(evalCases
        ? [
            [
              "node",
              [
                `--env-file-if-exists=${join(ROOT, ".env.local")}`,
                "--import",
                "tsx",
                "cli/eval.ts",
                "--task",
                "all",
                "--smoke",
                "--gate",
              ],
            ],
          ]
        : []),
    ];
    let log = "";
    for (const [cmd, args] of steps) {
      // The smoke gate is noisy (18 cases, a judge): when it fails, it runs
      // once more before the check fails and a merge is reverted.
      const tries = cmd === "node" ? 2 : 1;
      for (let attempt = 1; attempt <= tries; attempt += 1) {
        const result = spawnSync(cmd, args, {
          cwd: checkDir(),
          encoding: "utf8",
          // The injection eval clears tables, so the evals run in memory, as
          // in CI. A variable set here wins over the one in .env.local.
          ...(cmd === "node" && {
            env: { ...process.env, DATABASE_URL: "memory://" },
          }),
        });
        log += `$ ${cmd} ${args.join(" ")}\n${result.stdout ?? ""}${result.stderr ?? ""}${result.error ? `${result.error}\n` : ""}\n`;
        writeFileSync(path, log);
        if (result.status === 0) break;
        if (attempt === tries) {
          return {
            ok: false,
            failing: log.trimEnd().split("\n").slice(-40).join("\n"),
            path,
          };
        }
      }
    }
    return { ok: true, path };
  };
}

function revert({ pr, sha }) {
  // If BASE moved between the fetch and the push, start again from it.
  for (let attempt = 1; ; attempt += 1) {
    checkout();
    run("git", ["revert", "--no-edit", sha], { cwd: checkDir() });
    try {
      run("git", ["push", "-q", "origin", `HEAD:${BASE}`], { cwd: checkDir() });
      break;
    } catch (error) {
      if (attempt === 3) throw error;
    }
  }
  runGh([
    "pr",
    "comment",
    String(pr.number),
    "--body",
    `Reverted from ${BASE}: the branch check failed after this batch.`,
  ]);
}

function reopen({ issue }, failing) {
  runGh([
    "issue",
    "reopen",
    String(issue),
    "--comment",
    `Reverted from ${BASE}: the branch check failed after its batch.\n\n\`\`\`\n${failing}\n\`\`\``,
  ]);
}

function label(pr) {
  runGh([
    "label",
    "create",
    PERSON_LABEL,
    "--color",
    "d93f0b",
    "--description",
    "The fleet's queue left this for a person",
    "--force",
  ]);
  runGh(["pr", "edit", String(pr.number), "--add-label", PERSON_LABEL]);
}

function fix(pr, issue, reason) {
  const branch = pr.headRefName;
  const dir = worktree(issue, branch, branch);
  const prompt = fixBriefOf({ pr: pr.number, issue, branch, reason });
  return spawnAgent({ dir, issue, branch, prompt }).pid;
}

function comment(pr, body) {
  execFileSync("gh", ["pr", "comment", String(pr.number), "--body-file", "-"], {
    input: body,
    cwd: ROOT,
    stdio: ["pipe", "ignore", "inherit"],
  });
}

function saveState(state) {
  writeFileSync(join(ROOT, STATE_FILE), `${JSON.stringify(state, null, 2)}\n`);
}

function queueIo({ evalCases, log }) {
  const check = checker({ evalCases });
  let checks = 0;
  return {
    queueSnapshot: () => ({
      prs: JSON.parse(
        runGh([
          "pr",
          "list",
          "--base",
          BASE,
          "--state",
          "open",
          "--limit",
          "500",
          "--json",
          "number,headRefName,headRefOid,baseRefName,state,statusCheckRollup,labels",
        ]),
      ),
      state: readState(),
    }),
    now: () => Date.now(),
    isAlive,
    review,
    comment,
    merge,
    fix,
    label,
    revert,
    reopen,
    check: async () => {
      checks += 1;
      log(`Checking ${BASE} (check ${checks})`);
      const result = check();
      log(`${result.ok ? "Passed" : "Failed"}: ${result.path}`);
      return result;
    },
    checks: () => checks,
    save: saveState,
    log,
  };
}

function printBoard(rows) {
  for (const r of rows) console.log(`${r.head.padEnd(72)}  ${r.detail}`);
  console.log(counts(rows));
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function dispatchIo(log) {
  ensureBase(log);
  const version = run("claude", ["--version"]).trim().split(" ")[0];
  return {
    snapshot,
    start: { local: startLocal(version), cloud: startCloud(version) },
    openPr,
    save: saveState,
    log,
  };
}

const stamp = (line) =>
  console.log(`${new Date().toTimeString().slice(0, 8)} ${line}`);

async function mergeOnce(batch, { evalCases }) {
  const io = queueIo({ evalCases, log: stamp });
  const result = await mergeRound(io, { batch });
  stamp(
    `Reviewed ${result.reviewed}, merged ${result.merged}, reverted ${result.reverted.length}`,
  );
  if (!result.ok)
    throw new Error(
      `${BASE} still fails after reverting the batch: a person decides.`,
    );
}

async function runAll(slots, { batch, evalCases }) {
  const started = Date.now();
  const dio = dispatchIo(stamp);
  const qio = queueIo({ evalCases, log: stamp });
  let merged = 0;
  let reverted = 0;
  for (;;) {
    await round(dio, slots);
    const result = await mergeRound(qio, { batch });
    merged += result.merged;
    reverted += result.reverted.length;
    if (!result.ok) {
      stamp(
        `${BASE} still fails after reverting the batch: stopping for a person.`,
      );
      break;
    }
    const rows = board(snapshot());
    stamp(counts(rows));
    const open = ["queued", "local", "cloud", "fixing", "pr"];
    if (!rows.some((r) => open.includes(r.state))) {
      printBoard(rows);
      console.log(
        report(rows, {
          state: readState(),
          merged,
          reverted,
          checks: qio.checks(),
          minutes: Math.round((Date.now() - started) / 60_000),
        }),
      );
      return;
    }
    await sleep(120_000);
  }
}

async function dispatch(slots, { once }) {
  const log = stamp;
  const io = dispatchIo(log);
  for (;;) {
    const rows = await round(io, slots);
    log(counts(rows));
    const busy = rows.some((r) =>
      ["queued", "local", "cloud"].includes(r.state),
    );
    if (once || !busy) return;
    await sleep(45_000);
  }
}

const USAGE = [
  "Usage: node scripts/fleet.mjs file <path> [--dry-run]",
  "       node scripts/fleet.mjs dispatch --local <n> --cloud <n> [--once]",
  "       node scripts/fleet.mjs status",
  "       node scripts/fleet.mjs report [--json]",
  "  dispatch, status, report, merge and run take --base <branch> (day-22 by default).",
  "       node scripts/fleet.mjs merge --batch <n> [--no-eval]",
  "       node scripts/fleet.mjs run [--local <n>] [--cloud <n>] [--batch <n>] [--no-eval]",
].join("\n");

function slotsOf(values) {
  const slots = {
    local: Number(values.local ?? 0),
    cloud: Number(values.cloud ?? 0),
  };
  for (const [lane, n] of Object.entries(slots)) {
    if (!Number.isInteger(n) || n < 0) {
      throw new Error(`--${lane} must be a whole number of 0 or more.`);
    }
  }
  if (slots.local + slots.cloud === 0)
    throw new Error("Give --local or --cloud at least 1 slot.");
  return slots;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [command, ...args] = process.argv.slice(2);
  try {
    const at = args.indexOf("--base");
    const rest =
      at === -1 ? args : [...args.slice(0, at), ...args.slice(at + 2)];
    if (at !== -1) {
      if (
        command === "file" ||
        !/^[a-z0-9][a-z0-9-]*$/.test(args[at + 1] ?? "")
      ) {
        throw new Error(USAGE);
      }
      BASE = args[at + 1];
    }
    if (command === "file") {
      const { values, positionals } = parseArgs({
        args: rest,
        allowPositionals: true,
        options: { "dry-run": { type: "boolean" } },
      });
      if (positionals.length !== 1) throw new Error(USAGE);
      const dryRun = values["dry-run"] === true;
      const titles = file(readFileSync(positionals[0], "utf8"), { dryRun });
      console.log(`${titles.length} ${dryRun ? "to file" : "filed"}`);
    } else if (command === "dispatch") {
      const { values } = parseArgs({
        args: rest,
        options: {
          local: { type: "string" },
          cloud: { type: "string" },
          once: { type: "boolean" },
        },
      });
      await dispatch(slotsOf(values), { once: values.once === true });
    } else if (command === "merge" || command === "run") {
      const { values } = parseArgs({
        args: rest,
        options: {
          batch: { type: "string" },
          "no-eval": { type: "boolean" },
          ...(command === "run"
            ? { local: { type: "string" }, cloud: { type: "string" } }
            : {}),
        },
      });
      const batch = Number(values.batch ?? 6);
      if (!Number.isInteger(batch) || batch < 1) {
        throw new Error("--batch must be a whole number of 1 or more.");
      }
      const options = { batch, evalCases: values["no-eval"] !== true };
      if (command === "merge") await mergeOnce(batch, options);
      else {
        await runAll(
          slotsOf({ local: values.local ?? "6", cloud: values.cloud ?? "12" }),
          options,
        );
      }
    } else if (command === "status") {
      if (rest.length > 0) throw new Error(USAGE);
      printBoard(board(snapshot()));
    } else if (command === "report") {
      const json = rest.length === 1 && rest[0] === "--json";
      if (rest.length > 0 && !json) throw new Error(USAGE);
      const list = (args) => JSON.parse(runGh(args));
      run("git", ["fetch", "-q", "origin", BASE]);
      const subjects = run("git", ["log", "--format=%s", `origin/${BASE}`]);
      const n = numbers({
        issues: list([
          "issue",
          "list",
          "--label",
          LABEL,
          "--state",
          "all",
          "--limit",
          "500",
          "--json",
          "number,createdAt",
        ]),
        prs: list([
          "pr",
          "list",
          "--base",
          BASE,
          "--state",
          "merged",
          "--limit",
          "500",
          "--json",
          "number,headRefName,mergedAt",
        ]),
        reverts: subjects.split("\n").filter((s) => s.startsWith('Revert "'))
          .length,
      });
      console.log(numbersReport(n));
      if (json && n.merged === 0) {
        throw new Error(
          `No task has merged into ${BASE} yet: ${FLEET_JSON} is unchanged.`,
        );
      } else if (json) {
        writeFileSync(
          join(ROOT, FLEET_JSON),
          `${JSON.stringify({ base: BASE, ...n, at: new Date().toISOString() }, null, 2)}\n`,
        );
        console.log(`Wrote ${FLEET_JSON}.`);
      }
    } else {
      throw new Error(USAGE);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
