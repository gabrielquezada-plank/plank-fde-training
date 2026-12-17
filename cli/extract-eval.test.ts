import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

// The CLI is spawned, not imported, so the test sees what a user sees: the
// exit status and the two output streams. Nothing here launches Chrome or
// calls a model: a bad flag and --help both exit before the first browser
// launch, and a usage error never reaches a model call.
const CLI = fileURLToPath(new URL("./extract-eval.ts", import.meta.url));

const run = (...args: string[]) =>
  spawnSync(process.execPath, ["--import", "tsx", CLI, ...args], {
    encoding: "utf8",
    timeout: 60_000,
  });

describe("pnpm extract:eval flags", () => {
  it("rejects an unknown flag before it launches anything", () => {
    const result = run("--bogus");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("--bogus");
    expect(result.stderr).toContain("Usage: pnpm extract:eval");
    for (const output of [result.stdout, result.stderr]) {
      expect(output).not.toContain("| Document |");
      expect(output).not.toContain("No Chrome");
    }
  });

  it("rejects an extra positional before it launches anything", () => {
    const result = run("extra");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("extra");
    expect(result.stderr).toContain("Usage: pnpm extract:eval");
    for (const output of [result.stdout, result.stderr]) {
      expect(output).not.toContain("| Document |");
      expect(output).not.toContain("No Chrome");
    }
  });

  it("prints the usage and the cost for --help, and launches nothing", () => {
    const result = run("--help");
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Usage: pnpm extract:eval");
    expect(result.stdout).toContain("2 Haiku calls per document");
    expect(result.stdout).not.toContain("| Document |");
    expect(result.stderr).not.toContain("No Chrome");
  });
});
