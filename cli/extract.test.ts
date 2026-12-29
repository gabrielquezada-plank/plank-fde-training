import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Runs the CLI as pnpm does. Every case here must fail or print usage before
// any model is called, so these tests cost nothing and need no API key.
const CLI = resolve(__dirname, "extract.ts");

function run(...args: string[]) {
  return spawnSync(process.execPath, ["--import", "tsx", CLI, ...args], {
    encoding: "utf8",
  });
}

describe("pnpm extract", () => {
  it("rejects an unknown --as kind before any model call", () => {
    const result = run("x.pdf", "--as", "receipt");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'Unknown kind "receipt". Use one of: invoice, email, letter, job, contract.',
    );
  });

  it("rejects an empty --as instead of classifying", () => {
    const result = run("x.pdf", "--as", "");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'Unknown kind "". Use one of: invoice, email, letter, job, contract.',
    );
  });

  it("names a missing file instead of a raw ENOENT", () => {
    const result = run("missing.pdf", "--as", "invoice");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("No file at missing.pdf.");
    expect(result.stderr).not.toContain("ENOENT");
  });

  it("prints usage for --help", () => {
    const result = run("--help");
    expect(result.status).toBe(0);
    expect(result.stdout + result.stderr).toContain("Usage: pnpm extract");
  });
});
