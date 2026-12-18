import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

// The CLI runs as a child process, the way a person runs it. These cases stop
// before any model call, so they need no network and no API key.
const CLI = fileURLToPath(new URL("./explain.ts", import.meta.url));
const STACK_FRAME = /^\s+at /m;
const BANNER = /\$ pnpm explain/;

function explainCli(...args: string[]) {
  return spawnSync(process.execPath, ["--import", "tsx", CLI, ...args], {
    encoding: "utf8",
    timeout: 60_000,
  });
}

describe("pnpm explain arguments", () => {
  it("exits 1 on an unknown option, naming it, with no stack trace", () => {
    const run = explainCli("--bogus", "q");

    expect(run.status).toBe(1);
    expect(run.stderr).toContain("--bogus");
    expect(run.stderr).not.toMatch(STACK_FRAME);
    expect(run.stdout).not.toMatch(BANNER);
  });

  it("exits 1 with a one-line message and the usage when --model has no value", () => {
    const run = explainCli("q", "--model");

    expect(run.status).toBe(1);
    expect(run.stderr).toContain("Usage: pnpm explain");
    expect(run.stderr).not.toMatch(STACK_FRAME);
    expect(run.stdout).not.toMatch(BANNER);
  });

  it("prints the usage and exits 0 on --help", () => {
    const run = explainCli("--help");

    expect(run.status).toBe(0);
    expect(run.stdout).toContain(
      'Usage: pnpm explain "<question>" [--model <id>]',
    );
    expect(run.stdout).not.toMatch(BANNER);
  });
});
