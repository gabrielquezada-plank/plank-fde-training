// pnpm knowledge:index: rebuilds the knowledge base's search index in the
// database from content/knowledge, with Voyage embeddings when
// VOYAGE_API_KEY is set, and reports what it indexed.

import { embedder } from "@/lib/embeddings";
import { indexKnowledge } from "@/lib/knowledge";

// A function, not top-level await: tsx compiles this file to CommonJS.
async function main() {
  const report = await indexKnowledge(embedder);
  const mode = report.model
    ? `with ${report.model} embeddings`
    : "for word search only (no VOYAGE_API_KEY)";
  console.log(
    `Indexed ${report.documents} documents, ${report.chunks} chunks, ${mode}.`,
  );
  process.exit(0);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
