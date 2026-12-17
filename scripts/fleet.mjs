// node scripts/fleet.mjs file <path> [--dry-run]: files each task in a fleet
// backlog (docs/fleet-tasks.md) as a GitHub issue labeled "fleet".
//
// A task is a "## F-NN <title>" section with the 5 fields of the Task issue
// form. Its Constraints open with "- Changes only `a` and `b`.", the files it
// changes. Filing refuses a backlog where a field is missing, an id repeats, or
// 2 tasks change the same file, and skips a task already filed under its title.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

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

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [command, path, ...flags] = process.argv.slice(2);
  const unknown = flags.filter((flag) => flag !== "--dry-run");
  if (command !== "file" || !path || unknown.length > 0) {
    console.error("Usage: node scripts/fleet.mjs file <path> [--dry-run]");
    process.exit(1);
  }
  try {
    const titles = file(readFileSync(path, "utf8"), {
      dryRun: flags.includes("--dry-run"),
    });
    console.log(
      `${titles.length} ${flags.includes("--dry-run") ? "to file" : "filed"}`,
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
