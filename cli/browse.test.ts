import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

// Runs the CLI the way `pnpm browse` does. Every case here fails before a
// browser is looked for or a URL is fetched, so none launches Chrome or
// reaches the network.
function browse(...args: string[]) {
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      fileURLToPath(new URL("./browse.ts", import.meta.url)),
      ...args,
    ],
    {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      encoding: "utf8",
      timeout: 60_000,
    },
  );
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr.trim(),
  };
}

describe("pnpm browse", () => {
  it("rejects a --start without a scheme before looking for a browser", () => {
    const result = browse("--start", "example.com", "find x");
    expect(result.status).toBe(1);
    expect(result.stderr).toBe("--start must be an http or https URL.");
    expect(result.stderr).not.toContain("No browser found");
  });

  it("rejects a --start that is not http or https", () => {
    const result = browse("--start", "ftp://example.com", "find x");
    expect(result.status).toBe(1);
    expect(result.stderr).toBe("--start must be an http or https URL.");
  });

  it("prints usage and exits 0 for --help", () => {
    const result = browse("--help");
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Usage: pnpm browse");
  });

  it("checks --start before --steps", () => {
    const result = browse("--start", "example.com", "--steps", "0", "find x");
    expect(result.status).toBe(1);
    expect(result.stderr).toBe("--start must be an http or https URL.");
  });

  it("still rejects --steps 0 for a valid --start", () => {
    const result = browse(
      "--start",
      "https://example.com",
      "--steps",
      "0",
      "find x",
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toBe("--steps must be a whole number of 1 or more.");
  });
});
