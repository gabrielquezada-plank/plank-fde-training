/**
 * A recording read frame by frame. A vision model reads still frames, not
 * videos, so ffmpeg takes 1 frame every few seconds, the model describes the
 * frames in batches, and a text call writes the timeline. Questions are
 * answered from the frame notes, without another pass over the images.
 *
 * The audio track is out of scope: it needs a hosted speech-to-text provider.
 */

import { execFile, spawn } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";

import { generateText, type LanguageModel, Output } from "ai";
import { z } from "zod";

import type { Usage } from "@/lib/providers";

/** One frame: its time in seconds and its PNG bytes. */
export type Frame = { at: number; png: Uint8Array };

/** What the model saw in a frame, at its time in seconds. */
export type Scene = { at: number; text: string };

/** Seconds between frames, the most frames a recording gives, and the batch. */
export const EVERY = 2;
export const LIMIT = 90;
export const BATCH = 8;

/** The widest frame: a bigger recording is scaled down to this. */
export const MAX_WIDTH = 1024;

// Every PNG starts with these 8 bytes.
const SIGNATURE = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);

/**
 * Takes 1 frame every `every` seconds (the first at 0), at most `limit`
 * frames, scaled to at most 1024 pixels wide. ffmpeg writes them as PNGs to
 * standard output with no files on disk, and the output is cut at each PNG
 * signature. The file is an argument, never part of a shell command.
 */
export async function extractFrames(
  file: string,
  { every = EVERY, limit = LIMIT }: { every?: number; limit?: number } = {},
): Promise<Frame[]> {
  if (!(every > 0)) throw new Error("every must be more than 0 seconds.");
  const output = await run("ffmpeg", [
    "-v",
    "error",
    "-i",
    // Absolute, so a name starting with "-" can't read as an option.
    resolve(file),
    "-vf",
    `fps=1/${every},scale='min(${MAX_WIDTH},iw)':-2`,
    "-frames:v",
    String(limit),
    "-f",
    "image2pipe",
    "-vcodec",
    "png",
    "pipe:1",
  ]);
  return splitPngs(output).map((png, i) => ({ at: i * every, png }));
}

/** Cuts a stream of whole PNGs into one buffer each. */
export function splitPngs(stream: Uint8Array): Uint8Array[] {
  const starts: number[] = [];
  for (let i = 0; i + SIGNATURE.length <= stream.length; i++) {
    if (SIGNATURE.every((byte, j) => stream[i + j] === byte)) {
      starts.push(i);
      i += SIGNATURE.length - 1;
    }
  }
  return starts.map((start, i) => stream.subarray(start, starts[i + 1]));
}

/** A PNG's width and height, from its header. */
export function pngSize(png: Uint8Array): { width: number; height: number } {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/** The recording's length in seconds, from ffprobe. */
export async function duration(file: string): Promise<number> {
  const { stdout } = await promisify(execFile)("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "csv=p=0",
    resolve(file),
  ]).catch((error: NodeJS.ErrnoException) => {
    throw error.code === "ENOENT"
      ? new Error("ffprobe is not installed (brew install ffmpeg).")
      : error;
  });
  const seconds = Number(stdout.trim());
  if (!Number.isFinite(seconds)) {
    throw new Error(`ffprobe gave no duration for ${file}.`);
  }
  return seconds;
}

/** Seconds as m:ss, such as 0:04 or 2:30. */
export function clock(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

const DESCRIBE_PROMPT = `You describe frames from a screen or camera recording. For each frame, say in one or two sentences what it shows: the page or place, what is happening, and any words that matter, quoted exactly. Describe only what is visible. Return one note per frame, with the frame's time in seconds as given.`;

const Notes = z.object({
  frames: z
    .array(
      z.object({
        at: z.number().describe("The frame's time in seconds, as labeled."),
        text: z.string().describe("What the frame shows."),
      }),
    )
    .describe("One note per frame, in order."),
});

/**
 * Describes the frames, `batch` per call (8 by default), each image after a
 * text part with its time. Returns a note per frame, in order, and the tokens.
 */
export async function describeFrames(
  frames: Frame[],
  model: LanguageModel,
  { batch = BATCH }: { batch?: number } = {},
): Promise<{ scenes: Scene[]; usage: Usage }> {
  if (!Number.isInteger(batch) || batch < 1) {
    throw new Error("batch must be a whole number of 1 or more.");
  }
  const scenes: Scene[] = [];
  const usage: Usage = { inputTokens: 0, outputTokens: 0 };
  for (let start = 0; start < frames.length; start += batch) {
    const group = frames.slice(start, start + batch);
    const result = await generateText({
      model,
      system: DESCRIBE_PROMPT,
      messages: [
        {
          role: "user",
          content: group.flatMap((frame) => [
            {
              type: "text" as const,
              text: `Frame at ${clock(frame.at)} (${frame.at} seconds):`,
            },
            { type: "file" as const, mediaType: "image/png", data: frame.png },
          ]),
        },
      ],
      output: Output.object({ schema: Notes }),
    });
    add(usage, result.usage);
    // Matched by time, so a note the model skips or reorders can't shift the
    // rest; a frame with no note gets an empty one.
    const notes = new Map(result.output.frames.map((n) => [n.at, n.text]));
    for (const frame of group) {
      scenes.push({ at: frame.at, text: notes.get(frame.at)?.trim() ?? "" });
    }
  }
  return { scenes, usage };
}

const formatNotes = (scenes: Scene[]) =>
  scenes.map((s) => `${clock(s.at)} ${s.text}`).join("\n");

/**
 * Writes the timeline: one line per span of time, such as
 * "0:00–0:04 The Requests page lists…", merging consecutive frames that show
 * the same thing.
 */
export async function summarize(
  scenes: Scene[],
  model: LanguageModel,
): Promise<{ timeline: string; usage: Usage }> {
  const result = await generateText({
    model,
    system: `You write the timeline of a recording from notes on its frames, one note per frame with its time. Write one line per span of time, as "m:ss–m:ss what happens", starting at ${clock(scenes[0]?.at ?? 0)}. Merge consecutive frames that show the same thing into one span. A span ends at the time of its last frame. Plain text, no bullets or markdown.`,
    prompt: formatNotes(scenes),
  });
  return { timeline: result.text.trim(), usage: toUsage(result.usage) };
}

/** Answers a question from the frame notes, naming the time. */
export async function askRecording(
  scenes: Scene[],
  question: string,
  model: LanguageModel,
): Promise<{ answer: string; usage: Usage }> {
  const result = await generateText({
    model,
    system:
      "You answer questions about a recording from notes on its frames, one note per frame with its time as m:ss. Answer in a few sentences from the notes alone, and give the time (m:ss) of what you describe. If the notes don't say, say so.",
    prompt: `Frame notes:\n${formatNotes(scenes)}\n\nQuestion: ${question}`,
  });
  return { answer: result.text.trim(), usage: toUsage(result.usage) };
}

type SdkUsage = { inputTokens?: number; outputTokens?: number };

const toUsage = (spent: SdkUsage): Usage => ({
  inputTokens: spent.inputTokens ?? 0,
  outputTokens: spent.outputTokens ?? 0,
});

function add(total: Usage, spent: SdkUsage) {
  total.inputTokens += spent.inputTokens ?? 0;
  total.outputTokens += spent.outputTokens ?? 0;
}

/** Runs a program and returns its standard output, or rejects with stderr. */
function run(program: string, args: string[]): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { stdio: ["ignore", "pipe", "pipe"] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
    child.on("error", (error: NodeJS.ErrnoException) =>
      reject(
        error.code === "ENOENT"
          ? new Error(`${program} is not installed (brew install ffmpeg).`)
          : error,
      ),
    );
    child.on("close", (code) => {
      if (code === 0) resolve(new Uint8Array(Buffer.concat(out)));
      else {
        const message = Buffer.concat(err).toString().trim();
        reject(new Error(message || `${program} exited with code ${code}.`));
      }
    });
  });
}
