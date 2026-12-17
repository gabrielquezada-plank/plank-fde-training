import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

// Runs the CLI as a child process, the way `pnpm scrape` does. Every case
// exits before any fetch or model call, so no test reaches the network.
const run = (...args: string[]) =>
  spawnSync(process.execPath, ["--import", "tsx", "cli/scrape.ts", ...args], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 60_000,
  });

describe("pnpm scrape", () => {
  it("rejects a URL that is not http or https", () => {
    const result = run("example.com");

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      "The URL must start with http:// or https://.",
    );
    expect(result.stderr).toContain("Usage: pnpm scrape");
  });

  it("prints the usage for --help and exits 0", () => {
    const result = run("--help");

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Usage: pnpm scrape");
  });

  it("rejects --pages 0 before any fetch", () => {
    const result = run("https://x.example", "--pages", "0");

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("--pages must be");
  });
});
