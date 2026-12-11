import { readdir, readFile } from "node:fs/promises";
import { cacheLife } from "next/cache";
import path from "node:path";
import { z } from "zod";

/** Where the policy Markdown files live, one file per policy. */
export const POLICIES_DIR = path.join(process.cwd(), "content", "policies");

/** A policy's slug: lowercase letters and digits, joined by single hyphens. */
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** The teams that can own a policy. */
export const POLICY_OWNERS = [
  "Finance",
  "IT",
  "Operations",
  "Support",
] as const;

/** The front matter every policy file starts with. */
export const PolicyFrontMatter = z.strictObject({
  title: z.string().trim().min(1, "Give the policy a title."),
  slug: z
    .string()
    .regex(SLUG, "Use lowercase letters, digits and hyphens for the slug."),
  owner: z.enum(POLICY_OWNERS, {
    error: `Name the owning team: ${POLICY_OWNERS.join(", ")}.`,
  }),
  summary: z.string().trim().min(1, "Give the policy a one-line summary."),
  updated: z.iso.date("Write the updated date as YYYY-MM-DD."),
});
export type PolicyFrontMatter = z.infer<typeof PolicyFrontMatter>;

/** A policy: its front matter plus the Markdown body below it. */
export type Policy = PolicyFrontMatter & { body: string };

/** Thrown when a policy file can't be read as a policy. Names the file. */
export class InvalidPolicyError extends Error {
  constructor(file: string, problem: string) {
    super(`Invalid policy file ${file}:\n${problem}`);
    this.name = "InvalidPolicyError";
  }
}

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

/**
 * Parses one policy file. The front matter is a block of `key: value` lines
 * between `---` fences; values may be wrapped in quotes. The slug must match
 * the file name, so /policies/<slug> and the file can't drift apart.
 */
export function parsePolicy(source: string, file: string): Policy {
  const match = FRONT_MATTER.exec(source);
  if (!match) {
    throw new InvalidPolicyError(
      file,
      "It must start with front matter between --- lines.",
    );
  }

  const fields: Record<string, string> = {};
  for (const [index, line] of match[1].split(/\r?\n/).entries()) {
    if (line.trim() === "" || line.trimStart().startsWith("#")) continue;
    const pair = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (!pair) {
      throw new InvalidPolicyError(
        file,
        `Front matter line ${index + 1} is not "key: value": ${line}`,
      );
    }
    fields[pair[1]] = unquote(pair[2].trim());
  }

  const result = PolicyFrontMatter.safeParse(fields);
  if (!result.success) {
    throw new InvalidPolicyError(file, z.prettifyError(result.error));
  }

  const expected = path.basename(file, ".md");
  if (result.data.slug !== expected) {
    throw new InvalidPolicyError(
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

/** Parses every file and sorts the policies by title. Throws on the first invalid file. */
export function parsePolicies(
  files: { name: string; source: string }[],
): Policy[] {
  return files
    .map(({ name, source }) => parsePolicy(source, name))
    .sort((a, b) => a.title.localeCompare(b.title));
}

/** Whether a file in content/policies is a policy. CLAUDE.md holds instructions. */
export function isPolicyFile(name: string): boolean {
  return name.endsWith(".md") && name !== "CLAUDE.md";
}

/** Every policy in content/policies, sorted by title. Throws if any file is invalid. */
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
  const names = (await readdir(POLICIES_DIR)).filter(isPolicyFile);
  const files = await Promise.all(
    names.map(async (name) => ({
      name,
      source: await readFile(
        path.join(process.cwd(), "content", "policies", name),
        "utf8",
      ),
    })),
  );
  return parsePolicies(files);
}

/** Whether a value is shaped like a slug, so it can't name a path such as ../package. */
export function isPolicySlug(value: string): boolean {
  return SLUG.test(value);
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
