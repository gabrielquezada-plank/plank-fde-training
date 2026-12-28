import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

import { customer } from "@/lib/customer";
import { query } from "@/lib/db";
import type { Embedder } from "@/lib/embeddings";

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
export const OWNERS = customer.departments as [string, ...string[]];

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

/** Files that hold instructions for coding agents, not documents. */
const INSTRUCTION_FILES = new Set(["AGENTS.md", "CLAUDE.md"]);

/** Whether a file is a document, not an agent instruction file. */
export function isDocumentFile(name: string): boolean {
  return name.endsWith(".md") && !INSTRUCTION_FILES.has(name);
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

/** A document's place and description, without its body, for listings. */
export type DocumentSummary = Pick<
  PlacedDocument,
  "path" | "section" | "slug" | "title" | "owner" | "summary" | "updated"
>;

/** Every document's path, title and summary, section by section. */
export async function listDocuments(): Promise<DocumentSummary[]> {
  return (await readKnowledge()).map(
    ({ path, section, slug, title, owner, summary, updated }) => ({
      path,
      section,
      slug,
      title,
      owner,
      summary,
      updated,
    }),
  );
}

/** Whether a value names a section. */
export function isSection(value: string): value is Section {
  return (SECTIONS as readonly string[]).includes(value);
}

/**
 * The document at `<section>/<slug>`, or undefined. A path that isn't shaped
 * like one is refused before any file is read, so it can't reach outside the
 * knowledge base.
 */
export async function getDocument(
  docPath: string,
): Promise<PlacedDocument | undefined> {
  const [section, slug, ...rest] = docPath.split("/");
  if (rest.length > 0 || !isSection(section) || !slug || !isSlug(slug)) {
    return undefined;
  }
  const doc = (await readSection(section)).find((d) => d.slug === slug);
  return doc && { ...doc, section, path: docPath };
}

/** One ## section of a document: the unit search returns. */
export type Chunk = {
  /** `<path>#<anchor>`, such as policies/customer-refunds#what-agents-can-approve. */
  id: string;
  path: string;
  section: Section;
  title: string;
  heading: string;
  anchor: string;
  position: number;
  text: string;
};

/** The heading's anchor, as a Markdown renderer would make it. */
export function anchorOf(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

/**
 * Splits a document into one chunk per ## section. Text before the first
 * heading becomes an "Introduction" chunk. Each chunk keeps the document's
 * path and title, so a hit still says where it came from.
 */
export function chunksOf(doc: PlacedDocument): Chunk[] {
  const parts: { heading: string; lines: string[] }[] = [
    { heading: "Introduction", lines: [] },
  ];
  for (const line of doc.body.split(/\r?\n/)) {
    const match = /^##\s+(.+?)\s*$/.exec(line);
    if (match) parts.push({ heading: match[1], lines: [] });
    else parts[parts.length - 1].lines.push(line);
  }
  return parts
    .map(({ heading, lines }) => ({ heading, text: lines.join("\n").trim() }))
    .filter(({ text }) => text.length > 0)
    .map(({ heading, text }, position) => {
      const anchor = anchorOf(heading);
      return {
        id: `${doc.path}#${anchor}`,
        path: doc.path,
        section: doc.section,
        title: doc.title,
        heading,
        anchor,
        position,
        text,
      };
    });
}

/** What an embedder reads for a chunk: where it is, then what it says. */
const embeddingInput = (chunk: Chunk) =>
  `${chunk.title}: ${chunk.heading}\n\n${chunk.text}`;

/** pgvector's text form of a vector, for a $n::vector parameter. */
const asVector = (values: number[]) => `[${values.join(",")}]`;

export type IndexReport = {
  documents: number;
  chunks: number;
  /** The embedding model, or undefined for a words-only index. */
  model?: string;
};

/**
 * Writes every document's chunks to the chunks table, with embeddings when an
 * embedder is given. Idempotent per document path: a document's chunks are
 * replaced and the ones it no longer has are removed, leaving the rest alone.
 * Documents that no longer exist lose their chunks too.
 */
export async function indexKnowledge(
  embedder?: Embedder,
): Promise<IndexReport> {
  const docs = await readKnowledge();
  let total = 0;
  for (const doc of docs) {
    const chunks = chunksOf(doc);
    const vectors = embedder
      ? await embedder.embed(chunks.map(embeddingInput), "document")
      : undefined;
    for (const [i, chunk] of chunks.entries()) {
      await query(
        `insert into chunks
           (id, path, section, title, heading, anchor, position, text, embedding, model)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9::vector, $10)
         on conflict (tenant, id) do update set
           path = excluded.path, section = excluded.section,
           title = excluded.title, heading = excluded.heading,
           anchor = excluded.anchor, position = excluded.position,
           text = excluded.text, embedding = excluded.embedding,
           model = excluded.model`,
        [
          chunk.id,
          chunk.path,
          chunk.section,
          chunk.title,
          chunk.heading,
          chunk.anchor,
          chunk.position,
          chunk.text,
          vectors ? asVector(vectors[i]) : null,
          embedder?.model ?? null,
        ],
      );
    }
    await query(
      `delete from chunks where path = $1
         and not (id = any(string_to_array($2, chr(31))))`,
      [doc.path, chunks.map((c) => c.id).join("\x1f")],
    );
    total += chunks.length;
  }
  await query(
    `delete from chunks where not (path = any(string_to_array($1, chr(31))))`,
    [docs.map((d) => d.path).join("\x1f")],
  );
  return { documents: docs.length, chunks: total, model: embedder?.model };
}

/** A search hit: a chunk and how well it matched. */
export type Hit = Omit<Chunk, "position"> & { score: number };

export type FindResult = {
  /** "meaning" for cosine search over embeddings, "words" otherwise. */
  mode: "meaning" | "words";
  hits: Hit[];
};

/** The question's words, lowercased; stop words are dropped by Postgres. */
function wordsOf(text: string): string[] {
  return [...new Set(text.toLowerCase().match(/[a-z0-9]+/g) ?? [])];
}

const HIT_COLUMNS = "id, path, section, title, heading, anchor, text";

/**
 * The chunks that best answer a query, from the allowed sections only.
 * Searches by meaning when the index holds embeddings from this embedder,
 * and otherwise by words: any of the query's words may match, and chunks
 * that match more of them rank first. Builds the index on first use.
 */
export async function find(
  queryText: string,
  embedder?: Embedder,
  sections: readonly Section[] = SECTIONS,
  limit = 10,
): Promise<FindResult> {
  const [{ count }] = await query<{ count: number }>(
    "select count(*)::int as count from chunks",
  );
  if (count === 0) await indexKnowledge(embedder);

  const allowed = sections.join(",");
  if (embedder) {
    const [{ embedded }] = await query<{ embedded: boolean }>(
      "select exists(select 1 from chunks where model = $1) as embedded",
      [embedder.model],
    );
    if (embedded) {
      const [vector] = await embedder.embed([queryText], "query");
      const rows = await query<Hit & { score: number }>(
        `select ${HIT_COLUMNS}, 1 - (embedding <=> $1::vector) as score
         from chunks
         where model = $2 and section = any(string_to_array($3, ','))
         order by embedding <=> $1::vector
         limit $4`,
        [asVector(vector), embedder.model, allowed, limit],
      );
      return { mode: "meaning", hits: rows.map(withNumberScore) };
    }
  }

  const words = wordsOf(queryText);
  if (words.length === 0) return { mode: "words", hits: [] };
  // Each word is its own tsquery, so a chunk's matches can be counted; the
  // words are letters and digits only, and travel as one parameter.
  const rows = await query<Hit>(
    `with terms as (
       select q from unnest(string_to_array($1, ' ')) as w,
         lateral (select plainto_tsquery('english', w) as q) t
       where numnode(q) > 0
     )
     select ${HIT_COLUMNS},
       ts_rank(words, (select string_agg(q::text, ' | ')::tsquery from terms)) as score
     from chunks
     where section = any(string_to_array($2, ','))
       and exists (select 1 from terms where words @@ q)
     order by (select count(*) from terms where words @@ q) desc, score desc, id
     limit $3`,
    [words.join(" "), allowed, limit],
  );
  return {
    mode: "words",
    hits: rows.map(withNumberScore),
  };
}

const withNumberScore = <T extends { score: unknown }>(row: T) => ({
  ...row,
  score: Number(row.score),
});

/** A line that matched a grep, with where it is. */
export type GrepMatch = {
  path: string;
  heading: string;
  line: number;
  text: string;
};

/** The most lines grep returns, so a broad pattern can't flood a context. */
export const GREP_LIMIT = 50;

/**
 * Searches the documents' raw Markdown for a regular expression, case
 * insensitive, line by line. path narrows it to one section or one
 * document. An invalid pattern or an unknown path throws a clear error.
 */
export async function grep(
  pattern: string,
  where?: string,
  sections: readonly Section[] = SECTIONS,
): Promise<{ matches: GrepMatch[]; truncated: boolean }> {
  let regex: RegExp;
  try {
    regex = new RegExp(pattern, "i");
  } catch (error) {
    throw new Error(
      `Invalid pattern "${pattern}": ${(error as Error).message}`,
    );
  }

  let docs = (await readKnowledge()).filter((d) =>
    sections.includes(d.section),
  );
  if (where) {
    docs = docs.filter((d) => d.path === where || d.section === where);
    if (docs.length === 0) throw new Error(`There is no document at ${where}.`);
  }

  const matches: GrepMatch[] = [];
  for (const doc of docs) {
    let heading = "Introduction";
    for (const [index, line] of doc.body.split(/\r?\n/).entries()) {
      const match = /^##\s+(.+?)\s*$/.exec(line);
      if (match) heading = match[1];
      if (!regex.test(line)) continue;
      if (matches.length === GREP_LIMIT) return { matches, truncated: true };
      matches.push({ path: doc.path, heading, line: index + 1, text: line });
    }
  }
  return { matches, truncated: false };
}
