// pnpm compare:retrieval: answers 10 questions twice, from the 5 best chunks
// in one call and with the analyst and its specialists, on Haiku with the API key,
// and prints each pair graded with its tokens, then the totals. It spends
// money: run it once, with a go.

import { asOperator } from "@/lib/caller";
import {
  compareRetrieval,
  formatPair,
  formatSummary,
} from "@/lib/compare-retrieval";
import { embedder } from "@/lib/embeddings";
import { modelFor } from "@/lib/routing";

/** The same model on both sides, so the comparison measures retrieval. */
const MODEL = modelFor("research").modelId;

const USAGE = `Usage: pnpm compare:retrieval [--help]

Answers 10 questions twice, from the 5 best chunks and with the analyst and its
specialists, on ${MODEL} with the API key, and prints each pair with its tokens,
then the totals. It spends money: run it once, with a go.`;

/** Exits before any model call unless the arguments are exactly none or --help. */
function checkArgs(args: string[]) {
  if (args.includes("--help") || args.includes("-h")) {
    console.log(USAGE);
    process.exit(0);
  }
  const [first] = args;
  if (first !== undefined) {
    console.error(`Unexpected argument: ${first}\n\n${USAGE}`);
    process.exit(1);
  }
}

// A function, not top-level await: tsx compiles this file to CommonJS.
async function main() {
  checkArgs(process.argv.slice(2));
  console.log(
    `Comparing top-5 with the analyst on ${MODEL} (API key), find by ${embedder ? "meaning" : "words (no VOYAGE_API_KEY)"}…\n`,
  );
  const pairs = await compareRetrieval(modelFor("research"), {
    embedder,
    on: {
      pair: (pair, i) =>
        console.log(`${formatPair(pair, i)}\n\n${"-".repeat(60)}\n`),
    },
  });
  console.log(formatSummary(pairs));
  process.exit(0);
}

// The tools check the caller's role, and a command works as the operator.
asOperator(main).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
