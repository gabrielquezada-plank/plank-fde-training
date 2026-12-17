// node scripts/fleet.mjs file <path> [--dry-run]: files each task in a fleet
// backlog (docs/fleet-tasks.md) as a GitHub issue labeled "fleet".
// node scripts/fleet.mjs dispatch --local <n> --cloud <n> [--once]: gives each
// queued issue an agent, local slots first, refilling them every 45 seconds.
// node scripts/fleet.mjs status: one row per task, and a count per state.
//
// A task is a "## F-NN <title>" section with the 5 fields of the Task issue
// form. Its Constraints open with "- Changes only `a` and `b`.", the files it
// changes. Filing refuses a backlog where a field is missing, an id repeats, or
// 2 tasks change the same file, and skips a task already filed under its title.
import { execFileSync, spawn } from "node:child_process";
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

const BASE = "day-22";
const MODEL = "haiku";
const STATE_FILE = ".fleet.json";
export const MAX_ATTEMPTS = 3;
const CLOUD_TIMEOUT_MINUTES = 120;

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
  if (pr?.state === "MERGED") return row("merged");
  if (pr?.state === "OPEN")
    return row("pr", `pr #${pr.number}, CI ${ciOf(pr)}`);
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
  return issues
    .slice()
    .sort((a, b) => a.number - b.number)
    .map((task) => {
      const pr = prs.find((p) => isBranchOf(p.headRefName, task.number));
      const branch = branches.find((b) => isBranchOf(b, task.number));
      return rowOf(task, {
        pr,
        branch,
        entry: state[String(task.number)],
        now,
        isAlive,
      });
    });
}

/** The board's last line: a count per state, in a fixed order. */
export function counts(rows) {
  return ["merged", "pr", "local", "cloud", "queued", "failed"]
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
      "number,title",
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
      "number,headRefName,state,statusCheckRollup",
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

function startLocal(version) {
  return async (task) => {
    const dir = join(FLEET_DIR, String(task.number));
    mkdirSync(join(FLEET_DIR, "logs"), { recursive: true });
    if (existsSync(dir)) run("git", ["worktree", "remove", "--force", dir]);
    run("git", ["fetch", "-q", "origin", BASE]);
    run("git", [
      "worktree",
      "add",
      "-q",
      "-B",
      `fleet/${task.number}`,
      dir,
      `origin/${BASE}`,
    ]);
    run("pnpm", ["install", "--frozen-lockfile", "--silent"], { cwd: dir });
    const sessionId = randomUUID();
    const out = openSync(join(FLEET_DIR, "logs", `${task.number}.log`), "a");
    const child = spawn(
      "claude",
      [
        "-p",
        briefOf(task, { lane: "local", sessionId, version }),
        "--model",
        MODEL,
        "--session-id",
        sessionId,
        "--permission-mode",
        "acceptEdits",
        "--allowedTools",
        ...LOCAL_TOOLS,
        // Exact, so the agent can push its own branch and no other.
        `Bash(git push -u origin fleet/${task.number})`,
        "--strict-mcp-config",
        "--mcp-config",
        '{"mcpServers":{}}',
      ],
      { cwd: dir, detached: true, stdio: ["ignore", out, out] },
    );
    child.unref();
    if (!child.pid) throw new Error("claude didn't start");
    return { pid: child.pid, sessionId };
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

function printBoard(rows) {
  for (const r of rows) console.log(`${r.head.padEnd(72)}  ${r.detail}`);
  console.log(counts(rows));
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function dispatch(slots, { once }) {
  const log = (line) =>
    console.log(`${new Date().toTimeString().slice(0, 8)} ${line}`);
  ensureBase(log);
  const version = run("claude", ["--version"]).trim().split(" ")[0];
  const io = {
    snapshot,
    start: { local: startLocal(version), cloud: startCloud(version) },
    openPr,
    save: (state) =>
      writeFileSync(
        join(ROOT, STATE_FILE),
        `${JSON.stringify(state, null, 2)}\n`,
      ),
    log,
  };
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
  const [command, ...rest] = process.argv.slice(2);
  try {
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
    } else if (command === "status") {
      if (rest.length > 0) throw new Error(USAGE);
      printBoard(board(snapshot()));
    } else {
      throw new Error(USAGE);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
