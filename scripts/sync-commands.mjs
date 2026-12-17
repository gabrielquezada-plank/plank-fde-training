// pnpm sync:commands: writes .opencode/commands/<skill>.md from each skill in
// .claude/skills, so OpenCode runs the same workflows as /commands. The skills
// are the source; the commands folder is rewritten from scratch every time.
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const SKILLS = join(ROOT, ".claude/skills");
export const COMMANDS = join(ROOT, ".opencode/commands");

/** The skills' names, one per folder with a SKILL.md, sorted. */
export function skillNames() {
  return readdirSync(SKILLS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

/**
 * A skill's OpenCode command: its description as the only front matter, and
 * the skill's body, where $ARGUMENTS works the same. Throws when the skill has
 * no front matter or no description, so a broken skill fails the sync.
 */
export function renderCommand(skill) {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(skill);
  if (!match) throw new Error("The skill has no front matter.");
  const line = match[1].split("\n").find((l) => l.startsWith("description:"));
  if (!line) throw new Error("The skill has no description.");
  let description = line.slice("description:".length).trim();
  if (/^(["']).*\1$/.test(description)) description = description.slice(1, -1);
  const body = skill.slice(match[0].length);
  return `---\ndescription: ${JSON.stringify(description)}\n---\n${body}`;
}

/** Rewrites the commands folder from the skills. */
export function sync() {
  rmSync(COMMANDS, { recursive: true, force: true });
  mkdirSync(COMMANDS, { recursive: true });
  const names = skillNames();
  for (const name of names) {
    const skill = readFileSync(join(SKILLS, name, "SKILL.md"), "utf8");
    writeFileSync(join(COMMANDS, `${name}.md`), renderCommand(skill));
  }
  return names;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const names = sync();
  console.log(`Wrote ${names.length} commands to .opencode/commands.`);
}
