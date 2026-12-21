// pnpm video <file> [--every n] [--ask "<question>"]: reads a recording
// frame by frame and prints its timeline, and an answer with --ask. The frame
// descriptions are Haiku calls with images on the API key, so it is paid:
// 1 call per 8 frames, 1 for the timeline and 1 for the answer.

import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

import { costOf, type Usage } from "@/lib/providers";
import { modelFor } from "@/lib/routing";
import {
  askRecording,
  BATCH,
  clock,
  describeFrames,
  duration,
  EVERY,
  extractFrames,
  summarize,
} from "@/lib/video";

const MODEL = modelFor("read").modelId;
const USAGE = 'Usage: pnpm video <file> [--every n] [--ask "<question>"]';

// A function, not top-level await: tsx compiles this file to CommonJS.
async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      every: { type: "string" },
      ask: { type: "string" },
      help: { type: "boolean" },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }
  const [given] = positionals;
  if (!given || positionals.length > 1) throw new Error(USAGE);
  // pnpm runs scripts from the repository; INIT_CWD is where you ran it.
  const file = resolve(process.env.INIT_CWD ?? process.cwd(), given);
  if (!existsSync(file)) throw new Error(`No file at ${given}.`);
  if (!statSync(file).isFile()) throw new Error(`${given} isn't a file.`);
  const every = values.every === undefined ? EVERY : Number(values.every);
  if (!(Number.isFinite(every) && every > 0)) {
    throw new Error("--every must be a number of seconds.");
  }

  const model = modelFor("read");
  const seconds = await duration(file);
  const frames = await extractFrames(file, { every });
  const calls = Math.ceil(frames.length / BATCH);
  console.log(
    `${given}: ${clock(seconds)} long, ${frames.length} frame${frames.length === 1 ? "" : "s"} (1 every ${every} s), described in ${calls} call${calls === 1 ? "" : "s"}.`,
  );

  const spent: Usage[] = [];
  const described = await describeFrames(frames, model);
  spent.push(described.usage);
  const { timeline, usage } = await summarize(described.scenes, model);
  spent.push(usage);
  console.log(`\nTimeline\n${timeline}`);

  if (values.ask) {
    const asked = await askRecording(described.scenes, values.ask, model);
    spent.push(asked.usage);
    console.log(`\nQ: ${values.ask}\nA: ${asked.answer}`);
  }

  const total = spent.reduce(
    (sum, u) => ({
      inputTokens: sum.inputTokens + u.inputTokens,
      outputTokens: sum.outputTokens + u.outputTokens,
    }),
    { inputTokens: 0, outputTokens: 0 },
  );
  const cost = costOf(MODEL, total);
  console.error(
    `\n${MODEL}: ${total.inputTokens} in, ${total.outputTokens} out, ${cost === undefined ? "price unknown" : `$${cost.toFixed(4)}`}.`,
  );
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
