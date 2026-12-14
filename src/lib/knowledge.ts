import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

/**
 * The knowledge base: Markdown documents in content/knowledge/<section>/,
 * each with front matter and ## sections. This module reads and validates
 * them; the policy pages read the policies section through policies.ts.
 */

/** Where the knowledge base lives, one folder per section. */
export const KNOWLEDGE_DIR = path.join(process.cwd(), "content", "knowledge");

/** The sections, in the order a reader browses them. */
export const SECTIONS = ["policies", "manuals", "it", "faq", "people"] as const;
export type Section = (typeof SECTIONS)[number];

/** A slug: lowercase letters and digits, joined by single hyphens. */
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** The teams that can own a document. */
export const OWNERS = [
  "Finance",
  "IT",
  "Operations",
  "People",
  "Support",
] as const;

/** The front matter every document starts with. */
export const DocumentFrontMatter = z.strictObject({
  title: z.string().trim().min(1, "Give the document a title."),
  slug: z
    .string()
    .regex(SLUG, "Use lowercase letters, digits and hyphens for the slug."),
  owner: z.enum(OWNERS, {
    error: `Name the owning team: ${OWNERS.join(", ")}.`,
  }),
  summary: z.string().trim().min(1, "Give the document a one-line summary."),
  updated: z.iso.date("Write the updated date as YYYY-MM-DD."),
});
export type DocumentFrontMatter = z.infer<typeof DocumentFrontMatter>;

/** A document: its front matter plus the Markdown body below it. */
export type KnowledgeDocument = DocumentFrontMatter & { body: string };

/** Thrown when a file can't be read as a document. Names the file. */
export class InvalidDocumentError extends Error {
  constructor(file: string, problem: string) {
    super(`Invalid document file ${file}:\n${problem}`);
    this.name = "InvalidDocumentError";
  }
}

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

/**
 * Parses one document. The front matter is a block of `key: value` lines
 * between `---` fences; values may be wrapped in quotes. The slug must match
 * the file name, so a document's path and its file can't drift apart.
 */
export function parseDocument(source: string, file: string): KnowledgeDocument {
  const match = FRONT_MATTER.exec(source);
  if (!match) {
    throw new InvalidDocumentError(
      file,
      "It must start with front matter between --- lines.",
    );
  }

  const fields: Record<string, string> = {};
  for (const [index, line] of match[1].split(/\r?\n/).entries()) {
    if (line.trim() === "" || line.trimStart().startsWith("#")) continue;
    const pair = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (!pair) {
      throw new InvalidDocumentError(
        file,
        `Front matter line ${index + 1} is not "key: value": ${line}`,
      );
    }
    fields[pair[1]] = unquote(pair[2].trim());
  }

  const result = DocumentFrontMatter.safeParse(fields);
  if (!result.success) {
    throw new InvalidDocumentError(file, z.prettifyError(result.error));
  }

  const expected = path.basename(file, ".md");
  if (result.data.slug !== expected) {
    throw new InvalidDocumentError(
      file,
      `The slug "${result.data.slug}" must match the file name "${expected}".`,
    );
  }

  return { ...result.data, body: source.slice(match[0].length).trim() };
}

function unquote(value: string): string {
  const quoted = /^(["'])(.*)\1$/.exec(value);
  return quoted ? quoted[2] : value;
}

/** Whether a value is shaped like a slug, so it can't name a path such as ../package. */
export function isSlug(value: string): boolean {
  return SLUG.test(value);
}

/** Whether a file is a document. CLAUDE.md files hold instructions. */
export function isDocumentFile(name: string): boolean {
  return name.endsWith(".md") && name !== "CLAUDE.md";
}

/** Parses every file and sorts the documents by title. Throws on the first invalid file. */
export function parseDocuments(
  files: { name: string; source: string }[],
): KnowledgeDocument[] {
  return files
    .map(({ name, source }) => parseDocument(source, name))
    .sort((a, b) => a.title.localeCompare(b.title));
}

/** Every document in one section, sorted by title. Throws if any file is invalid. */
export async function readSection(
  section: Section,
): Promise<KnowledgeDocument[]> {
  const dir = path.join(KNOWLEDGE_DIR, section);
  const names = (await readdir(dir)).filter(isDocumentFile);
  const files = await Promise.all(
    names.map(async (name) => ({
      name,
      source: await readFile(path.join(dir, name), "utf8"),
    })),
  );
  return parseDocuments(files);
}

/** A document with its section and its path, `<section>/<slug>`. */
export type PlacedDocument = KnowledgeDocument & {
  section: Section;
  path: string;
};

/** Every document in the knowledge base, section by section. */
export async function readKnowledge(): Promise<PlacedDocument[]> {
  const sections = await Promise.all(
    SECTIONS.map(async (section) =>
      (await readSection(section)).map((doc) => ({
        ...doc,
        section,
        path: `${section}/${doc.slug}`,
      })),
    ),
  );
  return sections.flat();
}
