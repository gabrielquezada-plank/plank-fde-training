import { VOYAGE_API_KEY } from "@/lib/env";

/** Turns texts into vectors that sit near texts with a similar meaning. */
export type Embedder = {
  /** The model, stored with each chunk so a stale index is visible. */
  model: string;
  /** How many numbers each vector has; the chunks column is vector(1024). */
  dimensions: number;
  /** Documents and queries are embedded slightly differently by Voyage. */
  embed(texts: string[], kind: "document" | "query"): Promise<number[][]>;
};

const VOYAGE_URL = "https://api.voyageai.com/v1/embeddings";
/** Voyage takes up to 1,000 texts a request; smaller batches stay well under its token limit. */
const BATCH = 64;

/** Voyage AI's voyage-3.5, which returns 1024 numbers per text by default. */
export function voyage(
  apiKey: string,
  fetcher: typeof fetch = fetch,
): Embedder {
  return {
    model: "voyage-3.5",
    dimensions: 1024,
    async embed(texts, kind) {
      const vectors: number[][] = [];
      for (let i = 0; i < texts.length; i += BATCH) {
        const response = await fetcher(VOYAGE_URL, {
          method: "POST",
          headers: {
            authorization: `Bearer ${apiKey}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            input: texts.slice(i, i + BATCH),
            model: "voyage-3.5",
            input_type: kind,
          }),
        });
        if (!response.ok) {
          throw new Error(
            `Voyage AI answered ${response.status}: ${(await response.text()).slice(0, 200)}`,
          );
        }
        const body = (await response.json()) as {
          data: { index: number; embedding: number[] }[];
        };
        for (const item of [...body.data].sort((a, b) => a.index - b.index)) {
          vectors.push(item.embedding);
        }
      }
      return vectors;
    },
  };
}

/** The embedder, only when VOYAGE_API_KEY is set; otherwise search uses words. */
export const embedder: Embedder | undefined = VOYAGE_API_KEY
  ? voyage(VOYAGE_API_KEY)
  : undefined;
