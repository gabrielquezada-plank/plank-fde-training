import { readdirSync, readFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

// The brain's index stays honest: every note is listed, every Reviewed cell is a
// date, and every relative link points at a file that exists.

const ROOT = join(import.meta.dirname, "..");
const BRAIN = join(ROOT, "brain");
const INDEX = "README.md";

// Every Markdown note under brain/, relative to brain/, except the index and the archive.
function notes(dir = ""): string[] {
  return readdirSync(join(BRAIN, dir), { withFileTypes: true }).flatMap(
    (entry) => {
      const path = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) return path === "archive" ? [] : notes(path);
      return entry.name.endsWith(".md") && path !== INDEX ? [path] : [];
    },
  );
}

// The rows of the index table under "## Index", one per note.
function indexRows(): { note: string | undefined; reviewed: string }[] {
  const text = readFileSync(join(BRAIN, INDEX), "utf8");
  const section = text.split(/^## /m).find((part) => part.startsWith("Index"));
  if (section === undefined) throw new Error("brain/README.md has no Index");
  return section
    .split("\n")
    .filter((line) => line.startsWith("|"))
    .map((line) =>
      line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim()),
    )
    .filter(
      (cells) =>
        cells[0] !== "Note" && !cells.every((cell) => /^-+$/.test(cell)),
    )
    .map((cells) => ({
      note: /\]\(([^)\s]+)\)/.exec(cells[0])?.[1],
      reviewed: cells[2],
    }));
}

function isIsoDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

// Relative links in a note: [text](path) or [text](path#anchor), not http or mailto.
function relativeLinks(text: string): string[] {
  return [...text.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)]
    .map((match) => match[1])
    .filter((target) => !/^[a-z]+:/i.test(target) && !target.startsWith("#"))
    .map((target) => target.split("#")[0]);
}

describe("the brain index", () => {
  it("finds the notes to check", () => {
    expect(notes().length).toBeGreaterThan(0);
  });

  it("lists every note under brain/ in the index", () => {
    const indexed = indexRows().map((row) => row.note);
    expect(notes().filter((note) => !indexed.includes(note))).toEqual([]);
  });

  it("links every index row to a note that exists, once", () => {
    const rows = indexRows().map((row) => row.note);
    const bad = rows.filter(
      (note) => note === undefined || !notes().includes(note),
    );
    expect(bad).toEqual([]);
    expect(new Set(rows).size).toBe(rows.length);
  });

  it("gives every index row a Reviewed date in YYYY-MM-DD", () => {
    const bad = indexRows().filter((row) => !isIsoDate(row.reviewed));
    expect(bad.map((row) => `${row.note}: ${row.reviewed}`)).toEqual([]);
  });

  it("points every relative link in a brain note at a file that exists", () => {
    const broken: string[] = [];
    for (const note of [INDEX, ...notes()]) {
      const text = readFileSync(join(BRAIN, note), "utf8");
      for (const target of relativeLinks(text)) {
        const path = resolve(BRAIN, dirname(note), target);
        if (!existsSync(path)) broken.push(`${note} -> ${target}`);
      }
    }
    expect(broken).toEqual([]);
  });
});
