import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const CLI = fileURLToPath(new URL("./compare-retrieval.ts", import.meta.url));

/** Runs the CLI with tsx; the paid run is never reached by these args. */
function run(args: string[]) {
  return spawnSync(process.execPath, ["--import", "tsx", CLI, ...args], {
    encoding: "utf8",
  });
}

describe("compare:retrieval CLI arguments", () => {
  it("--help prints the usage and exits 0 without running the comparison", () => {
    const result = run(["--help"]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Usage: pnpm compare:retrieval");
    expect(result.stdout).toContain("spends money");
    expect(result.stdout).not.toContain("Comparing");
  });

  it("an unknown flag exits 1, names it, and does not run the comparison", () => {
    const result = run(["--bogus"]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("--bogus");
    expect(result.stdout).not.toContain("Comparing");
  });

  it("a positional argument exits 1 and does not run the comparison", () => {
    const result = run(["foo"]);
    expect(result.status).toBe(1);
    expect(result.stdout).not.toContain("Comparing");
  });
});
