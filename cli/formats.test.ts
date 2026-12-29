import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { findBrowser } from "@/lib/browser-agent";
import { route } from "@/lib/extract";
import { formatOf } from "@/lib/files";

// Spawned, not imported, so the test sees what a user sees. No key is passed,
// so nothing here can call a model.
const CLI = fileURLToPath(new URL("./formats.ts", import.meta.url));
const run = (...args: string[]) =>
  spawnSync(process.execPath, ["--import", "tsx", CLI, ...args], {
    encoding: "utf8",
    timeout: 60_000,
    env: { ...process.env, ANTHROPIC_API_KEY: "", DATABASE_URL: "memory://" },
  });

describe("pnpm formats", () => {
  it("rejects a bad flag or set, and says what a run costs", () => {
    for (const args of [["--bogus"], ["--set", "emails"], ["--save", ""]]) {
      const result = run(...args);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("Usage: pnpm formats");
    }
    expect(run("--help").stdout).toContain("paid: about 90 Haiku calls");
  }, 60_000);

  it("never writes into a folder with files in it", () => {
    const dir = mkdtempSync(join(tmpdir(), "formats-"));
    writeFileSync(join(dir, "mine.txt"), "mine");
    const result = run("--save", dir);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("new or empty folder");
    expect(readdirSync(dir)).toEqual(["mine.txt"]);
  }, 60_000);

  it.skipIf(!findBrowser())(
    "saves the 31 files with no model, each on the path it is meant for",
    async () => {
      const dir = join(mkdtempSync(join(tmpdir(), "formats-")), "new");
      const result = run("--save", dir);
      expect(result.stderr).toBe("");
      const files = readdirSync(dir);
      expect(files).toHaveLength(31);
      const paths = new Map<string, number>();
      for (const file of files) {
        const data = new Uint8Array(readFileSync(join(dir, file)));
        const mediaType = formatOf(data);
        if (!mediaType) throw new Error(`${file} has no known format`);
        if (mediaType === "xlsx") continue;
        const { path } = await route({ kind: "file", data, mediaType });
        const kind = `${file.includes("scan") ? "scan" : file.split(".")[1]} ${path}`;
        paths.set(kind, (paths.get(kind) ?? 0) + 1);
      }
      expect(Object.fromEntries(paths)).toEqual({
        "pdf text": 10,
        "scan file": 10,
        "docx text": 10,
      });
    },
    60_000,
  );
});
