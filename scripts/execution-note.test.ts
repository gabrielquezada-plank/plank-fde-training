import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

// docs/execution.md says which kind of work each operation is. A new route,
// action or Inngest function has to be given a kind there.

const ROOT = join(import.meta.dirname, "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const note = read("docs/execution.md");
/** The source files whose path from the root matches, tests left out. */
const files = readdirSync(join(ROOT, "src"), { recursive: true }).map((path) =>
  join("src", String(path)),
);
const sources = (pattern: RegExp) =>
  files.filter((path) => pattern.test(path) && !path.includes(".test."));

describe("docs/execution.md", () => {
  it("names every API route", () => {
    const routes = sources(/^src\/app\/api\/.*\/route\.ts$/).map((path) =>
      dirname(path).replace("src/app", ""),
    );
    expect(routes.length).toBeGreaterThan(10);
    expect(routes.filter((route) => !note.includes(`${route}\``))).toEqual([]);
  });

  it("names every Server Action", () => {
    const actions = sources(/^src\/lib\/.*-actions\.ts$/).flatMap((path) =>
      [...read(path).matchAll(/^export async function (\w+)/gm)].map(
        ([, name]) => name,
      ),
    );
    expect(actions.length).toBeGreaterThan(20);
    expect(actions.filter((name) => !note.includes(`\`${name}\``))).toEqual([]);
  });

  it("names every Inngest function", () => {
    const ids = sources(/^src\/inngest\/.*\.ts$/).flatMap((path) =>
      [...read(path).matchAll(/createFunction\(\s*\{\s*id: "([\w-]+)"/g)].map(
        ([, id]) => id,
      ),
    );
    expect(ids.length).toBeGreaterThan(5);
    expect(ids.filter((id) => !note.includes(`\`${id}\``))).toEqual([]);
  });
});
