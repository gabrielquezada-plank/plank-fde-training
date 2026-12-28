import { existsSync } from "node:fs";
import { dirname } from "node:path";

import { refresh } from "next/cache";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { RequestDetail } from "@/app/requests/[id]/_components/request-detail";
import { track } from "@/lib/analytics";
import { query } from "@/lib/db";
import { RATE_LIMIT_PER_HOUR } from "@/lib/env";
import { TESTER } from "@/lib/fixtures/signed-in";
import { listRecordings } from "@/lib/recordings";
import { askAboutRecording, attachRecording } from "@/lib/request-actions";
import { createRequest } from "@/lib/requests";
import {
  askRecording,
  describeFrames,
  duration,
  extractFrames,
  summarize,
} from "@/lib/video";

vi.mock("@/lib/auth", async () =>
  (await import("@/lib/fixtures/signed-in")).signedIn(),
);

// ffmpeg and the model are mocked: the action's own work is tested here. The
// pure helpers, such as clock(), stay real for the page's render.
vi.mock("@/lib/video", async (original) => ({
  ...(await original<typeof import("@/lib/video")>()),
  extractFrames: vi.fn(),
  duration: vi.fn(),
  describeFrames: vi.fn(),
  summarize: vi.fn(),
  askRecording: vi.fn(),
}));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(async () => {}) }));
// No visitor cookie and no request headers outside a real request.
vi.mock("@/lib/visitor", async (original) => ({
  ...(await original<typeof import("@/lib/visitor")>()),
  visitorId: async () => "tester",
}));
// refresh() only works inside a real Server Action; record the call instead.
vi.mock("next/cache", async (original) => ({
  ...(await original<typeof import("next/cache")>()),
  refresh: vi.fn(),
}));

const SCENES = [
  { at: 0, text: "The Requests page lists seven requests." },
  { at: 2, text: 'The chat box holds "Who approves a refund over $200?"' },
];
const TIMELINE =
  '0:00–0:01 The Requests page lists seven requests.\n0:02–0:03 The chat box holds "Who approves a refund over $200?"';
const USAGE = { inputTokens: 1000, outputTokens: 100 };

const video = (type = "video/mp4", bytes = 16) => {
  const data = new FormData();
  data.set(
    "file",
    new File([new Uint8Array(bytes)], "walkthrough.mp4", { type }),
  );
  return data;
};

const request = () =>
  createRequest({
    title: "Walkthrough of the refund flow",
    details: "See the attached recording.",
    team: "support",
    priority: "normal",
  });

/** Fills the caller's hourly window, as hit() computes it. */
async function fillLimit() {
  const hour = 60 * 60 * 1000;
  await query(
    "insert into rate_limits (key, window_start, count) values ($1, $2, $3)",
    [
      `user:${TESTER.id}`,
      new Date(Math.floor(Date.now() / hour) * hour).toISOString(),
      RATE_LIMIT_PER_HOUR,
    ],
  );
}

beforeEach(async () => {
  vi.clearAllMocks();
  await query("delete from requests");
  await query("delete from rate_limits");
  vi.mocked(duration).mockResolvedValue(13.4);
  vi.mocked(extractFrames).mockResolvedValue([
    { at: 0, png: new Uint8Array() },
    { at: 2, png: new Uint8Array() },
  ]);
  vi.mocked(describeFrames).mockResolvedValue({ scenes: SCENES, usage: USAGE });
  vi.mocked(summarize).mockResolvedValue({ timeline: TIMELINE, usage: USAGE });
});

describe("attachRecording", () => {
  it("reads the video, files its notes, tracks it, refreshes and removes the file", async () => {
    const { id } = await request();

    expect(await attachRecording(id, {}, video())).toEqual({});

    const [recording] = await listRecordings(id);
    expect(recording).toMatchObject({
      name: "walkthrough.mp4",
      seconds: 13.4,
      scenes: SCENES,
      summary: TIMELINE,
    });
    expect(track).toHaveBeenCalledWith("recording_attached", {
      requestId: id,
      seconds: 13,
      frames: 2,
      dollars: expect.any(Number),
    });
    expect(refresh).toHaveBeenCalledOnce();
    // ffmpeg read a fixed name in a temporary directory, now gone.
    const path = vi.mocked(extractFrames).mock.calls[0][0];
    expect(path).toMatch(/workbot-recording-.*[/\\]recording$/);
    expect(existsSync(dirname(path))).toBe(false);

    // The page shows the recording with its length, timeline and question box.
    const html = renderToStaticMarkup(await RequestDetail({ id }));
    expect(html).toContain("1 on this request");
    expect(html).toContain("walkthrough.mp4");
    expect(html).toContain("0:13 · read");
    expect(html).toContain("0:02–0:03 The chat box holds");
    expect(html).toContain("Ask about this recording");
    expect(html).toContain("Attach a recording");
  });

  it("removes the file and says so when reading fails", async () => {
    const { id } = await request();
    vi.mocked(describeFrames).mockRejectedValue(new Error("overloaded"));

    const state = await attachRecording(id, {}, video());

    expect(state.error).toMatch(/couldn't read that recording/);
    const path = vi.mocked(extractFrames).mock.calls[0][0];
    expect(existsSync(dirname(path))).toBe(false);
    expect(await listRecordings(id)).toEqual([]);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("spreads the frames over a recording longer than 3 minutes", async () => {
    const { id } = await request();
    vi.mocked(duration).mockResolvedValue(360);
    await attachRecording(id, {}, video());
    // 90 frames over 6 minutes: 1 every 4 seconds, not the first 3 minutes.
    expect(vi.mocked(extractFrames).mock.calls[0][1]).toEqual({ every: 4 });

    vi.mocked(duration).mockResolvedValue(13.4);
    await attachRecording(id, {}, video());
    expect(vi.mocked(extractFrames).mock.calls[1][1]).toEqual({ every: 2 });
  });

  it("names a server with no ffmpeg", async () => {
    const { id } = await request();
    vi.mocked(duration).mockRejectedValue(
      new Error("ffprobe is not installed (brew install ffmpeg)."),
    );
    expect((await attachRecording(id, {}, video())).error).toMatch(/no ffmpeg/);
  });

  it("refuses what isn't a video, or is empty, before any model call", async () => {
    const { id } = await request();
    expect((await attachRecording(id, {}, video("text/plain"))).error).toMatch(
      /isn't a video/,
    );
    expect(
      (await attachRecording(id, {}, video("video/mp4", 0))).error,
    ).toMatch(/Choose a video/);
    expect((await attachRecording(id, {}, new FormData())).error).toMatch(
      /Choose a video/,
    );
    expect(extractFrames).not.toHaveBeenCalled();
  });

  it("answers an unknown request with a 404, and stops over the hourly limit", async () => {
    await expect(
      attachRecording("00000000-0000-4000-8000-000000000000", {}, video()),
    ).rejects.toThrow();
    await expect(attachRecording(42, {}, video())).rejects.toThrow();

    const { id } = await request();
    await fillLimit();
    expect((await attachRecording(id, {}, video())).error).toMatch(
      /Too many requests/,
    );
    expect(extractFrames).not.toHaveBeenCalled();
  });
});

describe("askAboutRecording", () => {
  const question = (text: string) => {
    const data = new FormData();
    data.set("question", text);
    return data;
  };

  it("answers from the stored notes and returns the question with it", async () => {
    const { id } = await request();
    await attachRecording(id, {}, video());
    const [recording] = await listRecordings(id);
    vi.mocked(askRecording).mockResolvedValue({
      answer: "At 0:02 the chat box holds the refund question.",
      usage: USAGE,
    });

    const state = await askAboutRecording(
      recording.id,
      null,
      question(" What was typed into the chat? "),
    );

    expect(state).toEqual({
      question: "What was typed into the chat?",
      answer: "At 0:02 the chat box holds the refund question.",
    });
    expect(vi.mocked(askRecording).mock.calls[0][0]).toEqual(SCENES);
  });

  it("keeps the last answer for an empty question, and 404s an unknown recording", async () => {
    const last = { question: "Q", answer: "A" };
    expect(await askAboutRecording("x", last, question("   "))).toBe(last);
    await expect(
      askAboutRecording(
        "00000000-0000-4000-8000-000000000000",
        null,
        question("Anything?"),
      ),
    ).rejects.toThrow();
    expect(askRecording).not.toHaveBeenCalled();
  });
});
