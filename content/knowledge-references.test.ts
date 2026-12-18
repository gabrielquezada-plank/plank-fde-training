import { describe, expect, it } from "vitest";

import { readKnowledge } from "@/lib/knowledge";

/**
 * Every document cites other documents as "**Title** policy", "**Title** guide"
 * or "**Title** manual". The name must be the exact title of a document, or a
 * reader is sent to something that doesn't exist.
 */
const REFERENCE = /\*\*([^*]+)\*\* (policy|guide|manual)/g;

describe("knowledge base references", () => {
  it("names the exact title of an existing document in every reference", async () => {
    const documents = await readKnowledge();
    const titles = new Set(documents.map((doc) => doc.title));

    for (const doc of documents) {
      for (const match of doc.body.matchAll(REFERENCE)) {
        const name = match[1];
        expect(titles.has(name), `${doc.path}: ${name}`).toBe(true);
      }
    }
  });
});
