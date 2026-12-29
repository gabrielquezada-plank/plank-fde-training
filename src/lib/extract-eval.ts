import type { LanguageModel } from "ai";
import { z } from "zod";

import { KINDS, type Kind, schemas } from "@/lib/document-model";
import { classify } from "@/lib/documents";
import { SOURCES } from "@/lib/eval";
import { extract, type Given, type Path, route } from "@/lib/extract";
import type { Usage } from "@/lib/providers";

/**
 * Field-level scoring for the extraction eval. Code-based grading: each
 * expected field is compared with what was extracted, with rules loose
 * enough that a right answer in other words still counts.
 */

/** expected.json: each document's kind and the fields to check. */
export const Expected = z.record(
  z.string(),
  z.object({
    kind: z.enum(KINDS),
    fields: z.record(z.string(), z.unknown()),
    /** Where the case came from, as in the chat and triage sets. */
    source: z.enum(SOURCES),
    smoke: z.boolean().default(false),
    /** Rendered as a scan, so it goes to the model as the file. */
    scan: z.boolean().default(false),
  }),
);
export type Expected = z.infer<typeof Expected>;

const normal = (text: string) =>
  text.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Whether an extracted value matches the expected one:
 * - null: the extraction must be null (or missing).
 * - a string: the expected text appears in the extracted one, ignoring case
 *   and spacing, so a name inside a longer "From" line counts.
 * - a number: equal to the cent.
 * - a list: every expected item matches some extracted item.
 * - a record: every expected field matches.
 */
export function same(expected: unknown, actual: unknown): boolean {
  if (expected === null) return actual === null || actual === undefined;
  if (typeof expected === "string") {
    if (typeof actual !== "string" && typeof actual !== "number") return false;
    return normal(String(actual)).includes(normal(expected));
  }
  if (typeof expected === "number") {
    return typeof actual === "number" && Math.abs(actual - expected) < 0.005;
  }
  if (typeof expected === "boolean") return actual === expected;
  if (Array.isArray(expected)) {
    return (
      Array.isArray(actual) &&
      expected.every((item) => actual.some((got) => same(item, got)))
    );
  }
  if (typeof expected === "object") {
    if (typeof actual !== "object" || actual === null) return false;
    return Object.entries(expected).every(([key, value]) =>
      same(value, (actual as Record<string, unknown>)[key]),
    );
  }
  return false;
}

/** Scores a record's top-level fields against the expected ones. */
export function score(
  expected: Record<string, unknown>,
  data: Record<string, unknown>,
): { right: number; scored: number; wrong: string[] } {
  const wrong = Object.keys(expected).filter(
    (field) => !same(expected[field], data[field]),
  );
  const scored = Object.keys(expected).length;
  return { right: scored - wrong.length, scored, wrong };
}

export type Row = {
  file: string;
  expected: Kind;
  classified: Kind;
  right: number;
  scored: number;
  wrong: string[];
  /** What was read for each wrong field, to judge the miss. */
  got: Record<string, unknown>;
  /** The whole record, and how the document reached the model. */
  data: Record<string, unknown>;
  path: Path | null;
  usage: Usage;
};

/**
 * One document, sent the way ingest sends it: classify it, extract it with the expected kind's schema (so
 * a wrong kind costs the kind, not every field), and score the fields.
 */
export async function evaluate(
  file: string,
  given: Given,
  expected: Pick<Expected[string], "kind" | "fields">,
  model: LanguageModel,
  force?: "file",
): Promise<Row> {
  const { source, path } = await route(given, force);
  const classified = await classify(source, model);
  const extraction = await extract(source, schemas[expected.kind], model);
  const data = extraction.data as Record<string, unknown>;
  const { right, scored, wrong } = score(expected.fields, data);
  return {
    file,
    expected: expected.kind,
    classified: classified.kind,
    right,
    scored,
    wrong,
    got: Object.fromEntries(wrong.map((field) => [field, data[field]])),
    data,
    path,
    usage: {
      inputTokens: classified.usage.inputTokens + extraction.usage.inputTokens,
      outputTokens:
        classified.usage.outputTokens + extraction.usage.outputTokens,
    },
  };
}

export const HEADER =
  "| Document | Kind | Classified | Fields | Wrong |\n| --- | --- | --- | ---: | --- |";

export function row(result: Row): string {
  const kind =
    result.classified === result.expected
      ? result.classified
      : `**${result.classified}**`;
  return `| ${result.file} | ${result.expected} | ${kind} | ${result.right}/${result.scored} | ${result.wrong.join(", ") || "—"} |`;
}

/** The closing line: kinds right, then fields right with the percentage. */
export function summary(rows: Row[]): string {
  const kinds = rows.filter((r) => r.classified === r.expected).length;
  const right = rows.reduce((sum, r) => sum + r.right, 0);
  const scored = rows.reduce((sum, r) => sum + r.scored, 0);
  const percent = scored ? Math.round((right / scored) * 100) : 0;
  return `Kinds: ${kinds}/${rows.length} · Fields: ${right}/${scored} (${percent}%)`;
}
