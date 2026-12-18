import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// The eval renders every document from its HTML or text source, so the folder
// holds no binary files: each file is a key of expected.json, and none is a
// PDF or an image.
const DIR = join(import.meta.dirname, "documents");
const expectedName = "expected.json";

const files = readdirSync(DIR)
  .filter((name) => name !== ".DS_Store")
  .sort();
const expected = JSON.parse(
  readFileSync(join(DIR, expectedName), "utf8"),
) as Record<string, unknown>;

describe("content/eval/documents", () => {
  it("has a file for each key of expected.json and no other file", () => {
    const labeled = files.filter((name) => name !== expectedName);
    expect(labeled).toEqual(Object.keys(expected).sort());
  });

  it("has no PDF or image files", () => {
    const binary = files.filter((name) => /\.(pdf|png|jpe?g)$/i.test(name));
    expect(binary).toEqual([]);
  });
});
