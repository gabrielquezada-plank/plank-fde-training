import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Runs the real CLI with /exit on stdin, so no test calls a model. Each
// rejection must happen before a provider is created or stdin is read.
const CLI = fileURLToPath(new URL("./chat.ts", import.meta.url));

function chat(...args: string[]) {
  return spawnSync(process.execPath, ["--import", "tsx", CLI, ...args], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    input: "/exit\n",
    encoding: "utf8",
    timeout: 60_000,
  });
}

describe("pnpm chat flags", () => {
  it.each([
    ["--max-tokens", "0"],
    ["--max-tokens", "1.5"],
    ["--max-tokens=-5"],
  ])("rejects %s %s", (...args) => {
    const result = chat(...args);
    expect(result.status).toBe(1);
    expect(result.stderr.trim()).toBe(
      "--max-tokens must be a whole number of 1 or more.",
    );
  });

  it.each([["--temperature", "7"], ["--temperature=-0.1"]])(
    "rejects %s %s",
    (...args) => {
      const result = chat(...args);
      expect(result.status).toBe(1);
      expect(result.stderr.trim()).toBe(
        "--temperature must be a number from 0 to 1.",
      );
    },
  );

  it("accepts --temperature 0.5", () => {
    const result = chat("--temperature", "0.5");
    expect(result.status).toBe(0);
  });

  it("prints the usage and the slash commands for --help", () => {
    const result = chat("--help");
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Usage: pnpm chat");
    expect(result.stdout).toContain("/investigate <question>");
    expect(result.stdout).toContain("/exit");
  });
});
