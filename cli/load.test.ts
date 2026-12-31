import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const CLI = fileURLToPath(new URL("./load.ts", import.meta.url));
const run = (...args: string[]) =>
  spawnSync(process.execPath, ["--import", "tsx", CLI, ...args], {
    encoding: "utf8",
    timeout: 60_000,
    env: { ...process.env, ANTHROPIC_API_KEY: "" },
  });

describe("pnpm load", () => {
  it("says what it costs, and starts nothing on a bad flag or without a key", () => {
    expect(run("--help").stdout).toContain("--paid reads them with Haiku");
    for (const args of [["--bogus"], ["--scale", "0"], ["--scale", "2"]]) {
      const result = run(...args);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("Usage: pnpm load");
    }
    const paid = run("--paid");
    expect(paid.status).toBe(1);
    expect(paid.stderr).toContain("Set ANTHROPIC_API_KEY");
  }, 60_000);
});
