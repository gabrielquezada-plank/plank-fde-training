// pnpm extract:eval: classifies and extracts the 18 labeled documents in
// content/eval/documents and prints a Markdown row per document, then the
// kinds right and the fields right. Chrome renders each document: an invoice
// as a PDF, everything else as a screenshot (a .txt email is shown in a
// <pre>), so the eval exercises the PDF and image paths with no binary files
// in the repository. 2 Haiku calls per document on the API key, so it is
// paid; it runs the documents one after another.

import { parseArgs } from "node:util";

const USAGE = "Usage: pnpm extract:eval [--help]";
const HELP = `${USAGE}

Classifies and extracts the 18 labeled documents, then prints a row per
document and the scores. It is paid: 2 Haiku calls per document on the API
key, 36 calls in all. It takes no other options.`;

// A function, not top-level await: tsx compiles this file to CommonJS.
async function main() {
  // Flags are read before anything else. An unknown flag or an extra
  // positional is a usage error, so it exits before any browser or model.
  let help: boolean;
  try {
    const { values } = parseArgs({
      args: process.argv.slice(2),
      allowPositionals: false,
      options: { help: { type: "boolean" } },
    });
    help = values.help ?? false;
  } catch (error) {
    throw new Error(
      `${error instanceof Error ? error.message : error}\n${USAGE}`,
    );
  }
  if (help) {
    console.log(HELP);
    return;
  }

  // Loaded here, not at the top: these modules need the API key at load time,
  // and --help and usage errors must not need it.
  const { modelFor } = await import("@/lib/routing");
  const { documents } = await import("@/lib/eval-documents");
  const { evaluate, HEADER, row, summary } = await import("@/lib/extract-eval");
  const { costOf } = await import("@/lib/providers");

  const model = modelFor("extract");
  const rows = [];
  const expected: Record<string, Record<string, unknown>> = {};
  console.log(HEADER);
  for await (const { file, labels, source } of documents()) {
    expected[file] = labels.fields;
    const result = await evaluate(file, source, labels, model);
    rows.push(result);
    console.log(row(result));
  }

  console.log(`\n${summary(rows)}`);
  const misses = rows.filter((r) => r.wrong.length);
  if (misses.length) {
    console.log("\nWhat was read for each wrong field:");
    for (const miss of misses) {
      for (const [field, value] of Object.entries(miss.got)) {
        console.log(
          `- ${miss.file} ${field}: ${JSON.stringify(value)} (expected ${JSON.stringify(expected[miss.file][field])})`,
        );
      }
    }
  }
  const usage = rows.reduce(
    (sum, r) => ({
      inputTokens: sum.inputTokens + r.usage.inputTokens,
      outputTokens: sum.outputTokens + r.usage.outputTokens,
    }),
    { inputTokens: 0, outputTokens: 0 },
  );
  const cost = costOf(model.modelId, usage);
  console.error(
    `\n${rows.length * 2} calls on ${model.modelId}: ${usage.inputTokens} in, ${usage.outputTokens} out, ${cost === undefined ? "price unknown" : `$${cost.toFixed(4)}`}.`,
  );
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
