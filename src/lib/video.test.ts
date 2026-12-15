import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { MockLanguageModelV4 } from "ai/test";
import { afterAll, describe, expect, it } from "vitest";

import {
  askRecording,
  clock,
  describeFrames,
  duration,
  extractFrames,
  type Frame,
  pngSize,
  type Scene,
  splitPngs,
  summarize,
} from "@/lib/video";

function installed(program: string): boolean {
  try {
    execFileSync(program, ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}
// CI installs ffmpeg, so there a missing one fails instead of skipping.
const FFMPEG = installed("ffmpeg") || Boolean(process.env.CI);

/** A model that answers each call with the next reply, recording prompts. */
function scripted(...replies: string[]) {
  const prompts: unknown[] = [];
  let index = 0;
  const model = new MockLanguageModelV4({
    doGenerate: async ({ prompt }) => {
      prompts.push(prompt);
      return {
        content: [
          {
            type: "text",
            text: replies[Math.min(index++, replies.length - 1)],
          },
        ],
        finishReason: { unified: "stop", raw: undefined },
        usage: {
          inputTokens: {
            total: 100,
            noCache: 100,
            cacheRead: undefined,
            cacheWrite: undefined,
          },
          outputTokens: { total: 10, text: 10, reasoning: undefined },
        },
        warnings: [],
      };
    },
  });
  return { model, prompts };
}

type Part = { type: string; mediaType?: string; text?: string };
const userParts = (prompt: unknown): Part[] =>
  (prompt as { role: string; content: Part[] }[]).find((m) => m.role === "user")
    ?.content ?? [];

const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const frame = (at: number): Frame => ({
  at,
  png: Uint8Array.of(...PNG_HEAD, at),
});

describe("splitPngs and clock", () => {
  it("cuts a stream of PNGs at each signature", () => {
    const stream = Uint8Array.of(...PNG_HEAD, 1, 2, ...PNG_HEAD, 3);
    expect(splitPngs(stream).map((png) => Array.from(png))).toEqual([
      [...PNG_HEAD, 1, 2],
      [...PNG_HEAD, 3],
    ]);
    expect(splitPngs(new Uint8Array())).toEqual([]);
  });

  it("writes seconds as m:ss", () => {
    expect([0, 4, 59.9, 60, 150].map(clock)).toEqual([
      "0:00",
      "0:04",
      "0:59",
      "1:00",
      "2:30",
    ]);
  });
});

describe("describeFrames", () => {
  it("sends the frames in batches, each image after a text part with its time", async () => {
    const notes = (...ats: number[]) =>
      JSON.stringify({
        frames: ats.map((at) => ({ at, text: `Frame ${at}` })),
      });
    const { model, prompts } = scripted(notes(0, 2, 4), notes(6, 8));
    const frames = [0, 2, 4, 6, 8].map(frame);

    const { scenes, usage } = await describeFrames(frames, model, {
      batch: 3,
    });

    expect(prompts).toHaveLength(2);
    const first = userParts(prompts[0]);
    expect(first.filter((p) => p.type === "file")).toHaveLength(3);
    expect(first.map((p) => p.type)).toEqual([
      "text",
      "file",
      "text",
      "file",
      "text",
      "file",
    ]);
    expect(first[0].text).toContain("0:00");
    expect(first[1].mediaType).toBe("image/png");
    expect(first[4].text).toContain("0:04");
    expect(scenes).toEqual(
      [0, 2, 4, 6, 8].map((at) => ({ at, text: `Frame ${at}` })),
    );
    expect(usage).toEqual({ inputTokens: 200, outputTokens: 20 });
  });

  it("refuses a batch that isn't a whole number of 1 or more", async () => {
    const { model, prompts } = scripted("{}");
    for (const batch of [0, -1, 1.5]) {
      await expect(
        describeFrames([frame(0)], model, { batch }),
      ).rejects.toThrow(/batch/);
    }
    expect(prompts).toHaveLength(0);
  });

  it("matches notes by time, leaving a skipped frame empty", async () => {
    const { model } = scripted(
      JSON.stringify({
        frames: [
          { at: 4, text: "Third" },
          { at: 0, text: "First" },
        ],
      }),
    );
    const { scenes } = await describeFrames([0, 2, 4].map(frame), model);
    expect(scenes.map((s) => s.text)).toEqual(["First", "", "Third"]);
  });
});

describe("summarize and askRecording", () => {
  const SCENES: Scene[] = [
    { at: 0, text: "The Requests page lists 7 requests." },
    { at: 2, text: "The Requests page lists 7 requests." },
    { at: 4, text: 'The chat box holds "Who approves a refund?"' },
  ];

  it("writes the timeline from the frame notes", async () => {
    const { model, prompts } = scripted(
      '0:00–0:02 The Requests page lists 7 requests.\n0:04–0:04 The chat box holds "Who approves a refund?"\n',
    );
    const { timeline } = await summarize(SCENES, model);
    expect(timeline.split("\n")).toEqual([
      "0:00–0:02 The Requests page lists 7 requests.",
      '0:04–0:04 The chat box holds "Who approves a refund?"',
    ]);
    // The notes go in as text, with their times; no images.
    const text = JSON.stringify(prompts[0]);
    expect(text).toContain("0:04 The chat box");
    expect(text).not.toContain('"type":"file"');
  });

  it("answers from the notes, with the time", async () => {
    const { model, prompts } = scripted(
      'At 0:04 the chat box holds "Who approves a refund?"',
    );
    const { answer } = await askRecording(
      SCENES,
      "What was typed into the chat?",
      model,
    );
    expect(answer).toMatch(/0:04/);
    expect(JSON.stringify(prompts[0])).toContain(
      "What was typed into the chat?",
    );
  });
});

describe.runIf(FFMPEG)("extractFrames and duration (ffmpeg)", () => {
  const dir = mkdtempSync(join(tmpdir(), "workbot-video-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  /** A test pattern that ffmpeg generates, so the repo holds no video. */
  const pattern = (name: string, size: string, seconds: number) => {
    const file = join(dir, name);
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      `testsrc=duration=${seconds}:size=${size}:rate=10`,
      "-pix_fmt",
      "yuv420p",
      file,
    ]);
    return file;
  };

  it("takes 1 frame every 2 seconds from 0, as PNGs", async () => {
    const file = pattern("small.mp4", "320x240", 5);

    const frames = await extractFrames(file);

    expect(frames.map((f) => f.at)).toEqual([0, 2, 4]);
    expect(Array.from(frames[0].png.subarray(0, 8))).toEqual(PNG_HEAD);
    expect(pngSize(frames[0].png)).toEqual({ width: 320, height: 240 });
    expect(await duration(file)).toBeCloseTo(5, 0);
    expect(await extractFrames(file, { every: 1, limit: 2 })).toHaveLength(2);
  });

  it("scales a 1600-pixel-wide recording down to 1024", async () => {
    const file = pattern("wide.mp4", "1600x900", 1);
    const [first] = await extractFrames(file);
    expect(pngSize(first.png)).toEqual({ width: 1024, height: 576 });
  });

  it("rejects with ffmpeg's message for a file that isn't a video", async () => {
    await expect(extractFrames(join(dir, "missing.mp4"))).rejects.toThrow(
      /No such file/,
    );
  });
});
