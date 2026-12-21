import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { chromium } from "playwright-core";
import { describe, expect, it } from "vitest";

import { findBrowser } from "@/lib/browser-agent";
import { modelFor } from "@/lib/routing";
import { LIVE_PROVIDER } from "@/lib/env";
import {
  askRecording,
  describeFrames,
  extractFrames,
  summarize,
} from "@/lib/video";

function hasFfmpeg(): boolean {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

const SCENES = [
  { label: "SCENE ONE", words: "Welcome to the warehouse", color: "#dbeafe" },
  {
    label: "SCENE TWO",
    words: "Badge printer is out of labels",
    color: "#fef3c7",
  },
  { label: "SCENE THREE", words: "Order arrives on Friday", color: "#dcfce7" },
];

// The frames go to the model through the AI SDK, which the Claude Code CLI
// cannot stand in for, so this runs only on the API key, with Chrome and
// ffmpeg installed: pnpm test:live:api src/lib/video.live.test.ts.
describe("video live", () => {
  it.runIf(LIVE_PROVIDER === "anthropic" && findBrowser() && hasFfmpeg())(
    "reads each scene's label, writes a timeline from 0:00 and answers which scene said what",
    async () => {
      const dir = mkdtempSync(join(tmpdir(), "workbot-video-live-"));
      try {
        // Chrome draws the labels: the reference ffmpeg had no drawtext.
        const browser = await chromium.launch({
          ...findBrowser(),
          headless: true,
        });
        try {
          const page = await browser.newPage({
            viewport: { width: 960, height: 540 },
          });
          for (const [i, scene] of SCENES.entries()) {
            await page.setContent(
              `<body style="margin:0;height:100vh;display:grid;place-content:center;text-align:center;font-family:sans-serif;background:${scene.color}"><h1 style="font-size:72px;margin:0">${scene.label}</h1><p style="font-size:40px">${scene.words}</p></body>`,
            );
            writeFileSync(
              join(dir, `scene-${i + 1}.png`),
              await page.screenshot(),
            );
          }
        } finally {
          await browser.close();
        }
        // Each image shows for 3 seconds: a 9-second recording.
        const file = join(dir, "walk.mp4");
        execFileSync("ffmpeg", [
          "-v",
          "error",
          "-framerate",
          "1/3",
          "-i",
          join(dir, "scene-%d.png"),
          "-r",
          "10",
          "-pix_fmt",
          "yuv420p",
          file,
        ]);

        const model = modelFor("read");
        const frames = await extractFrames(file);
        const { scenes } = await describeFrames(frames, model);
        const { timeline } = await summarize(scenes, model);
        const { answer } = await askRecording(
          scenes,
          "What did the second scene say?",
          model,
        );
        console.log({ frames: frames.length, scenes, timeline, answer });

        const notes = scenes
          .map((s) => s.text)
          .join("\n")
          .toLowerCase();
        for (const { words } of SCENES) {
          expect(notes).toContain(words.toLowerCase());
        }
        expect(timeline.trimStart()).toMatch(/^0:00/);
        expect(answer.toLowerCase()).toContain("out of labels");
        expect(answer).toMatch(/0:0[3-5]/);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );
});
