// pnpm compare:retrieval: answers 10 questions twice, from the 5 best chunks
// in one call and with the analyst and its specialists, on Haiku with the API key,
// and prints each pair graded with its tokens, then the totals. It spends
// money: run it once, with a go.

import { chatModel } from "@/lib/chat";
import {
  compareRetrieval,
  formatPair,
  formatSummary,
} from "@/lib/compare-retrieval";
import { embedder } from "@/lib/embeddings";

/** The same model on both sides, so the comparison measures retrieval. */
const MODEL = "claude-haiku-5-5";

// A function, not top-level await: tsx compiles this file to CommonJS.
async function main() {
  console.log(
    `Comparing top-5 with the analyst on ${MODEL} (API key), find by ${embedder ? "meaning" : "words (no VOYAGE_API_KEY)"}…\n`,
  );
  const pairs = await compareRetrieval(chatModel(MODEL), {
    embedder,
    on: {
      pair: (pair, i) =>
        console.log(`${formatPair(pair, i)}\n\n${"-".repeat(60)}\n`),
    },
  });
  console.log(formatSummary(pairs));
  process.exit(0);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
