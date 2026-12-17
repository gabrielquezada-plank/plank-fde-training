import { cacheLife } from "next/cache";
import path from "node:path";

import {
  DocumentFrontMatter,
  InvalidDocumentError,
  isDocumentFile,
  isSlug,
  KNOWLEDGE_DIR,
  OWNERS,
  parseDocument,
  parseDocuments,
  readSection,
  type KnowledgeDocument,
} from "@/lib/knowledge";

/**
 * The policies: a thin view of the knowledge base's policies section, for
 * the /policies pages and the agents that search them. Parsing and
 * validation live in knowledge.ts.
 */

/** Where the policy Markdown files live, one file per policy. */
export const POLICIES_DIR = path.join(KNOWLEDGE_DIR, "policies");

/** The teams that can own a policy: the same as any document. */
export const POLICY_OWNERS = OWNERS;

/** The front matter every policy file starts with. */
export const PolicyFrontMatter = DocumentFrontMatter;
export type PolicyFrontMatter = DocumentFrontMatter;

/** A policy: its front matter plus the Markdown body below it. */
export type Policy = KnowledgeDocument;

/** Thrown when a policy file can't be read as a policy. Names the file. */
export const InvalidPolicyError = InvalidDocumentError;

/** Parses one policy file; the slug must match the file name. */
export const parsePolicy = parseDocument;

/** Parses every file and sorts the policies by title. */
export const parsePolicies = parseDocuments;

/** Whether a file in the policies folder is a policy, not an agent instruction file. */
export const isPolicyFile = isDocumentFile;

/** Whether a value is shaped like a slug, so it can't name a path such as ../package. */
export const isPolicySlug = isSlug;

/** Every policy, sorted by title. Throws if any file is invalid. */
export async function listPolicies(): Promise<Policy[]> {
  "use cache";
  // The files only change with a deploy.
  cacheLife("max");
  return readPolicies();
}

/**
 * Reads and validates every policy file, without Next.js's cache, for code
 * that runs outside the app, such as the terminal's research chain.
 */
export async function readPolicies(): Promise<Policy[]> {
  return readSection("policies");
}

/**
 * The policy with this slug, or undefined when there is none. A value that
 * isn't a slug is refused before any file is read.
 */
export async function getPolicy(slug: string): Promise<Policy | undefined> {
  if (!isPolicySlug(slug)) return undefined;
  const policies = await listPolicies();
  return policies.find((policy) => policy.slug === slug);
}

/** Words too common to tell policies apart. */
const STOP_WORDS = new Set(
  "the and for are can a an to of in on at by or is it be as with without what when who how does do any our you your their this that from has have may not alone".split(
    " ",
  ),
);

/** A text's words, lowercased, with a plural s dropped, so refunds finds refund. */
function words(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? [])
    .filter((word) => word.length > 2 && !STOP_WORDS.has(word))
    .map((word) => (word.length > 3 ? word.replace(/s$/, "") : word));
}

/** A policy that mentions the question's words, and the lines that matched. */
export type PolicyMatch = {
  slug: string;
  title: string;
  owner: string;
  score: number;
  lines: string[];
};

/**
 * The policies that mention a question's words, best first. Each matching
 * line of the body counts once, and each question word in the title counts 3
 * times. Plain word matching is enough for a handful of documents.
 */
export async function searchPolicies(
  question: string,
  policies?: Policy[],
): Promise<PolicyMatch[]> {
  const asked = new Set(words(question));
  if (asked.size === 0) return [];
  const all = policies ?? (await readPolicies());
  return all
    .map((policy) => {
      const lines = policy.body
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && words(line).some((w) => asked.has(w)));
      const inTitle = new Set(words(policy.title).filter((w) => asked.has(w)))
        .size;
      return {
        slug: policy.slug,
        title: policy.title,
        owner: policy.owner,
        score: lines.length + 3 * inTitle,
        lines,
      };
    })
    .filter((match) => match.score > 0)
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
}
