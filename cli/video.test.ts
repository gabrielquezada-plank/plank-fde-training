import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

// Every case here fails before duration(), so none of them needs ffmpeg. The
// PATH holds an empty directory, so a case that did reach ffmpeg would fail
// loudly instead of finding a real one.
let bare: string;

beforeAll(() => {
  bare = mkdtempSync(join(tmpdir(), "video-cli-"));
});

afterAll(() => {
  rmSync(bare, { recursive: true, force: true });
});

function video(...args: string[]) {
  // Only the variables the CLI reads. NODE_ENV is set because the Node types
  // require it on ProcessEnv.
  const result = spawnSync(
    process.execPath,
    ["--import", "tsx", "cli/video.ts", ...args],
    {
      cwd: ROOT,
      encoding: "utf8",
      env: { NODE_ENV: "test", PATH: bare, INIT_CWD: ROOT },
    },
  );
  return {
    status: result.status,
    stdout: result.stdout.trim(),
    stderr: result.stderr.trim(),
  };
}

describe("pnpm video", () => {
  it("rejects a directory before running ffprobe", () => {
    expect(video("cli")).toMatchObject({
      status: 1,
      stderr: "cli isn't a file.",
    });
  });

  it("rejects an --every that is not finite", () => {
    expect(video("package.json", "--every", "Infinity")).toMatchObject({
      status: 1,
      stderr: "--every must be a number of seconds.",
    });
  });

  it("prints the usage for --help", () => {
    const result = video("--help");
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/^Usage: pnpm video/);
  });

  it("says when the file does not exist", () => {
    expect(video("missing.mp4")).toMatchObject({
      status: 1,
      stderr: "No file at missing.mp4.",
    });
  });
});
