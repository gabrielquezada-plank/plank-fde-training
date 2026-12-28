import { z } from "zod";

import { customer } from "@/lib/customer";
import { embedder as defaultEmbedder, type Embedder } from "@/lib/embeddings";
import {
  anchorOf,
  chunksOf,
  find,
  getDocument,
  grep,
  readSection,
  SECTIONS,
  type PlacedDocument,
  type Section,
} from "@/lib/knowledge";
import { tool, type Tool } from "@/lib/tool";

/**
 * The knowledge base's tools, which explore it the way a person browses
 * files: find to locate, ls to see a document's shape, cat to read one
 * section, grep for an exact phrase. Each set is scoped to some sections,
 * and a path outside them reads exactly like a path that doesn't exist, so a
 * scoped set never reveals what else is there.
 */

/** What a customer may read: the public web chat sees only these. */
export const customerSections: readonly Section[] = z
  .array(z.enum(SECTIONS))
  .parse(customer.customerSections);

/** How many chunks find returns. */
export const FIND_LIMIT = 10;
/** The most characters grep returns, and the longest line it shows. */
export const GREP_CHARACTERS = 4_000;
/** The longest pattern grep accepts: the public chat's pattern is anyone's. */
export const GREP_PATTERN_LENGTH = 200;
const GREP_LINE = 200;

const notFound = (path: string) =>
  new Error(`There is no document at ${path}.`);

/** The document at a path, only if its section is allowed. */
async function documentAt(
  path: string,
  sections: readonly Section[],
): Promise<PlacedDocument> {
  const doc = await getDocument(path);
  if (!doc || !sections.includes(doc.section)) throw notFound(path);
  return doc;
}

const cut = (line: string, max: number) =>
  line.length > max ? `${line.slice(0, max - 1)}…` : line;

/**
 * The 4 knowledge tools over the given sections, every section by default.
 * They are public only while all their sections are the customers'.
 */
export function knowledgeTools(
  sections: readonly Section[] = SECTIONS,
  embedder: Embedder | undefined = defaultEmbedder,
): Tool[] {
  const access = sections.every((s) => customerSections.includes(s))
    ? "public"
    : "viewer";
  const findTool = tool({
    name: "find",
    access,
    description: `Searches the knowledge base and returns the ${FIND_LIMIT} sections that best match, best first, each as its score, its path (document#section) and its title and heading. Call it first for any question about the company, then read the sections that look right with cat.`,
    input: z.object({
      query: z.string().min(1).describe("The question or its key words"),
    }),
    run: async ({ query }) => {
      const { mode, hits } = await find(query, embedder, sections, FIND_LIMIT);
      if (hits.length === 0) return `No sections match (searched by ${mode}).`;
      return [
        `Searched by ${mode}. ${hits.length} sections, best first:`,
        ...hits.map(
          (h) => `${h.score.toFixed(3)}  ${h.id}  (${h.title}: ${h.heading})`,
        ),
      ].join("\n");
    },
  });

  const ls = tool({
    name: "ls",
    access,
    description:
      'Lists the knowledge base: with no path, its sections; with a section, such as "faq", its documents with their summaries; with a document, such as "faq/returns", its sections, as paths for cat. Call it to see what exists or how a document is laid out.',
    input: z.object({
      path: z
        .string()
        .default("")
        .describe('Empty for the root, a section, or "<section>/<slug>"'),
    }),
    run: async ({ path }) => {
      const where = path.trim().replace(/^\/+|\/+$/g, "");
      if (where === "") {
        const counts = await Promise.all(
          sections.map(
            async (s) => `${s}/  (${(await readSection(s)).length} documents)`,
          ),
        );
        return counts.join("\n");
      }
      if (!where.includes("/")) {
        const section = sections.find((s) => s === where);
        if (!section) throw notFound(where);
        return (await readSection(section))
          .map((d) => `${section}/${d.slug}  ${d.title}: ${d.summary}`)
          .join("\n");
      }
      const doc = await documentAt(where, sections);
      return [
        `${doc.title} (owner: ${doc.owner}, updated ${doc.updated})`,
        ...chunksOf(doc).map((c) => `${c.id}  ${c.heading}`),
      ].join("\n");
    },
  });

  const cat = tool({
    name: "cat",
    access,
    description:
      'Reads the knowledge base: one section by its path, such as "policies/customer-refunds#what-agents-can-approve", as find and ls list it, or a whole document by "<section>/<slug>". Call it before relying on anything find returned.',
    input: z.object({
      path: z
        .string()
        .min(1)
        .describe('"<section>/<slug>#<section-anchor>" or "<section>/<slug>"'),
    }),
    run: async ({ path }) => {
      const [docPath, anchor] = path.trim().split("#", 2);
      const doc = await documentAt(docPath, sections);
      const header = `${doc.title} (${doc.path}, owner: ${doc.owner}, updated ${doc.updated})`;
      if (anchor === undefined) return `${header}\n\n${doc.body.trim()}`;
      const chunk = chunksOf(doc).find(
        (c) => c.anchor === anchor || c.anchor === anchorOf(anchor),
      );
      if (!chunk) {
        throw new Error(
          `${doc.path} has no section "${anchor}". Its sections: ${chunksOf(doc)
            .map((c) => c.anchor)
            .join(", ")}.`,
        );
      }
      return `${header}\n## ${chunk.heading}\n\n${chunk.text}`;
    },
  });

  const grepTool = tool({
    name: "grep",
    access,
    description: `Searches the documents' text for a regular expression of at most ${GREP_PATTERN_LENGTH} characters, ignoring case, and returns each matching line with its document, section and line number. Call it for an exact phrase or figure, such as \\$200 or "store credit", optionally in one section or document.`,
    input: z.object({
      pattern: z
        .string()
        .min(1)
        .max(GREP_PATTERN_LENGTH)
        .describe("A regular expression"),
      path: z
        .string()
        .optional()
        .describe('A section, or "<section>/<slug>", to search only there'),
    }),
    run: async ({ pattern, path }) => {
      const { matches, truncated } = await grep(
        pattern,
        path?.trim() || undefined,
        sections,
      );
      if (matches.length === 0) return `No lines match ${pattern}.`;
      const lines: string[] = [];
      let size = 0;
      let cutShort = truncated;
      for (const m of matches) {
        const line = `${m.path}#${anchorOf(m.heading)}:${m.line}: ${cut(m.text.trim(), GREP_LINE)}`;
        if (size + line.length > GREP_CHARACTERS) {
          cutShort = true;
          break;
        }
        lines.push(line);
        size += line.length + 1;
      }
      if (cutShort) {
        lines.push(
          `(more lines match; showing ${lines.length}. Narrow the pattern or add a path.)`,
        );
      }
      return lines.join("\n");
    },
  });

  return [findTool, ls, cat, grepTool];
}
