// pnpm extract <file or url> [--as invoice|email|letter|job]: reads a
// document into its kind's record and prints it with a confidence per field
// and the fields to check. Each attempt is a Haiku call on the API key (a PDF
// or an image is billed by the token), so it is paid.

import { resolve } from "node:path";
import { parseArgs } from "node:util";

import { chatModel } from "@/lib/chat";
import { KINDS, type Kind, schemas } from "@/lib/document-model";
import { extract, fromPath, THRESHOLD } from "@/lib/extract";
import { costOf } from "@/lib/providers";

const MODEL = "claude-haiku-5-5";
const USAGE = `Usage: pnpm extract <file or url> [--as ${KINDS.join("|")}]`;

// A function, not top-level await: tsx compiles this file to CommonJS.
async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { as: { type: "string" } },
  });
  const [given] = positionals;
  if (!given || positionals.length > 1) throw new Error(USAGE);
  const kind = values.as as Kind | undefined;
  if (!kind) {
    // Classifying the document first comes with the documents ticket.
    throw new Error(`Name the kind with --as for now.\n${USAGE}`);
  }
  if (!KINDS.includes(kind)) throw new Error(USAGE);

  // pnpm runs scripts from the repository; INIT_CWD is where you ran it.
  const path = /^https?:\/\//i.test(given)
    ? given
    : resolve(process.env.INIT_CWD ?? process.cwd(), given);
  const source = await fromPath(path);
  const result = await extract(source, schemas[kind], chatModel(MODEL));

  console.log(`${kind}\n`);
  console.log(JSON.stringify(result.data, null, 2));
  console.log("\nConfidence");
  for (const field of Object.keys(schemas[kind].shape)) {
    const score = result.confidence[field];
    const flag = result.review.includes(field) ? "  ← check" : "";
    console.log(
      `  ${field.padEnd(18)} ${score === undefined ? "—" : score.toFixed(2)}${flag}`,
    );
  }
  console.log(
    result.review.length
      ? `\nCheck (under ${THRESHOLD}): ${result.review.join(", ")}`
      : `\nNothing to check: every field is at ${THRESHOLD} or more.`,
  );
  const cost = costOf(MODEL, result.usage);
  console.error(
    `\n${result.attempts} attempt${result.attempts === 1 ? "" : "s"} on ${MODEL}: ${result.usage.inputTokens} in, ${result.usage.outputTokens} out, ${cost === undefined ? "price unknown" : `$${cost.toFixed(4)}`}.`,
  );
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
