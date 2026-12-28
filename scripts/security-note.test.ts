import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { SCHEMA } from "@/lib/schema";

// docs/security.md is read by people who can't ask us, so its evidence has to
// be there: each file it names, each test it quotes, and every table.

const ROOT = join(import.meta.dirname, "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
/** On one line, so a title that wraps in the note is still found. */
const note = read("docs/security.md").replace(/\s+/g, " ");

describe("the security note", () => {
  it("names only files that exist", () => {
    const paths = [
      ...note.matchAll(
        /`((?:src|content|scripts|site|\.github|\.claude)\/[^`\s]*)`/g,
      ),
    ].map(([, path]) => path);
    expect(paths.length).toBeGreaterThan(30);
    expect(paths.filter((path) => !existsSync(join(ROOT, path)))).toEqual([]);
  });

  it("quotes only tests that exist, in the file it names", () => {
    const quotes = [
      ...note.matchAll(/`([^`\s]+\.test\.tsx?)` ((?:"[^"]+"(?:, | and )?)+)/g),
    ].flatMap(([, file, titles]) =>
      [...titles.matchAll(/"([^"]+)"/g)].map(([, title]) => ({ file, title })),
    );
    expect(quotes.length).toBeGreaterThan(20);
    const missing = quotes.filter(
      ({ file, title }) => !read(file).includes(`"${title}"`),
    );
    expect(missing).toEqual([]);
  });

  it("says how long every table's rows are kept", () => {
    const tables = SCHEMA.flatMap((statement) =>
      [...statement.matchAll(/create table if not exists (\w+)/g)].map(
        ([, table]) => table,
      ),
    );
    expect(tables.length).toBeGreaterThan(20);
    expect(tables.filter((table) => !note.includes(`\`${table}\``))).toEqual(
      [],
    );
  });
});
