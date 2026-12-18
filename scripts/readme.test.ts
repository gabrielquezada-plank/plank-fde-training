import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// The README's terminal tools stay honest: every CLI script has a row that says
// whether it spends money, every `pnpm <word>` it names exists, and every
// UPPER_CASE variable it names is in .env.example.

const ROOT = join(import.meta.dirname, "..");
const read = (file: string) => readFileSync(join(ROOT, file), "utf8");

const readme = read("README.md");
const readmeLines = readme.split("\n");
const pkg = JSON.parse(read("package.json")) as {
  scripts: Record<string, string>;
};
const envExample = read(".env.example");

// The scripts that run a file under cli/, such as `pnpm chat`.
const cliScripts = Object.entries(pkg.scripts)
  .filter(([, command]) => /cli\/[\w-]+\.ts/.test(command))
  .map(([name]) => name);

// Words after `pnpm` that are commands of pnpm itself, not scripts.
const PNPM_COMMANDS = new Set(["install", "add", "exec", "dlx", "run"]);

describe("README terminal tools", () => {
  it("has a row, marked paid, free or mixed, for every CLI script", () => {
    const missing = cliScripts.filter(
      (name) =>
        !readmeLines.some(
          (line) =>
            line.startsWith(`| \`pnpm ${name}\``) &&
            /\| (paid|free|mixed) +\|$/.test(line),
        ),
    );
    expect(missing).toEqual([]);
  });

  it("names only pnpm commands that exist", () => {
    const named = [...readme.matchAll(/pnpm ([a-z][a-z:-]*)/g)].map(
      (match) => match[1],
    );
    const unknown = [...new Set(named)].filter(
      (word) => !Object.hasOwn(pkg.scripts, word) && !PNPM_COMMANDS.has(word),
    );
    expect(unknown).toEqual([]);
  });

  it("names only environment variables that .env.example lists", () => {
    const listed = new Set(
      [...envExample.matchAll(/^([A-Z][A-Z0-9_]*)=/gm)].map(
        (match) => match[1],
      ),
    );
    const named = [...readme.matchAll(/`([A-Z][A-Z0-9_]{2,})`/g)].map(
      (match) => match[1],
    );
    const unknown = [...new Set(named)].filter((name) => !listed.has(name));
    expect(unknown).toEqual([]);
  });
});
