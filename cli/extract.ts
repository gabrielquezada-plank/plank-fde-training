// pnpm extract <file or url> [--as invoice|email|letter|job] [--file]: reads a
// document into its kind's record and prints it with a confidence per field
// and the fields to check. Without --as, a first call classifies the
// document. --file sends a PDF as the file even when it has text, to compare
// the 2 paths. Each call is a Haiku call on the API key (a PDF
// or an image is billed by the token), so it is paid.

import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

import { KINDS, type Kind, schemas } from "@/lib/document-model";
import { classify } from "@/lib/documents";
import { extract, fromPath, route, THRESHOLD } from "@/lib/extract";
import { costOf } from "@/lib/providers";
import { modelFor } from "@/lib/routing";

const MODEL = modelFor("extract").modelId;
const USAGE = `Usage: pnpm extract <file or url> [--as ${KINDS.join("|")}] [--file]`;

// A function, not top-level await: tsx compiles this file to CommonJS.
async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      as: { type: "string" },
      file: { type: "boolean" },
      help: { type: "boolean" },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }
  const [given] = positionals;
  if (!given || positionals.length > 1) throw new Error(USAGE);
  // Checked by presence, not truthiness: `--as ""` is a kind that is not one.
  if (values.as !== undefined && !KINDS.includes(values.as as Kind)) {
    throw new Error(
      `Unknown kind "${values.as}". Use one of: ${KINDS.join(", ")}.`,
    );
  }
  const givenKind = values.as as Kind | undefined;

  const isUrl = /^https?:\/\//i.test(given);
  // pnpm runs scripts from the repository; INIT_CWD is where you ran it.
  const path = isUrl
    ? given
    : resolve(process.env.INIT_CWD ?? process.cwd(), given);
  if (!isUrl && !existsSync(path)) throw new Error(`No file at ${given}.`);
  const { source, path: sent } = await route(
    await fromPath(path),
    values.file ? "file" : undefined,
  );
  const model = modelFor("extract");
  const usage = { inputTokens: 0, outputTokens: 0 };
  let kind = givenKind;
  if (!kind) {
    // Without --as, a first cheap call names the kind.
    const classified = await classify(source, model);
    kind = classified.kind;
    usage.inputTokens += classified.usage.inputTokens;
    usage.outputTokens += classified.usage.outputTokens;
  }
  const result = await extract(source, schemas[kind], model);
  usage.inputTokens += result.usage.inputTokens;
  usage.outputTokens += result.usage.outputTokens;

  console.log(
    `${kind}${givenKind ? "" : " (classified)"}${sent ? `, read from its ${sent}` : ""}\n`,
  );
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
  const cost = costOf(MODEL, usage);
  const calls = result.attempts + (givenKind ? 0 : 1);
  console.error(
    `\n${calls} call${calls === 1 ? "" : "s"} on ${MODEL}: ${usage.inputTokens} in, ${usage.outputTokens} out, ${cost === undefined ? "price unknown" : `$${cost.toFixed(4)}`}.`,
  );
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
