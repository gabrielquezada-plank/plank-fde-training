import { io } from "next/cache";
import { z } from "zod";

import { query } from "@/lib/db";

/**
 * Prompts that change without a deploy. Each prompt has numbered versions,
 * and each version a share of the traffic, out of 100. A caller lands on a
 * version by a hash of its caller, so the same person keeps seeing the same
 * version while two are compared, and rolling back is giving the old
 * version its traffic back.
 *
 * Reading the prompt is one indexed query per request. A product at scale
 * would cache it for a minute.
 */

/** The longest prompt a version can hold. */
export const MAX_PROMPT_LENGTH = 20_000;
export const MAX_NOTE_LENGTH = 200;

const number = z.coerce.number().int();

export const PromptVersion = z.object({
  name: z.string(),
  version: number,
  text: z.string(),
  note: z.string(),
  share: number,
  createdAt: z
    .union([z.iso.datetime(), z.date()])
    .transform((value) =>
      typeof value === "string" ? value : value.toISOString(),
    ),
});
export type PromptVersion = z.output<typeof PromptVersion>;

const COLUMNS = `name, version, text, note, share, created_at as "createdAt"`;

/** A prompt's versions, newest first. */
export async function versions(name: string): Promise<PromptVersion[]> {
  await io();
  const rows = await query(
    `select ${COLUMNS} from prompts where name = $1 order by version desc`,
    [name],
  );
  return rows.map((row) => PromptVersion.parse(row));
}

export const NewVersion = z.object({
  text: z
    .string()
    .trim()
    .min(1, "Write the prompt.")
    .max(
      MAX_PROMPT_LENGTH,
      `A prompt can be at most ${MAX_PROMPT_LENGTH.toLocaleString("en-US")} characters.`,
    ),
  note: z
    .string()
    .trim()
    .min(1, "Say what changed.")
    .max(
      MAX_NOTE_LENGTH,
      `A note can be at most ${MAX_NOTE_LENGTH} characters.`,
    ),
});

/**
 * Adds the next version of a prompt with no traffic. The number is taken in
 * the insert itself; when two versions are added at once and both take the
 * same number, the one that loses tries again.
 */
export async function addVersion(
  name: string,
  text: string,
  note: string,
): Promise<PromptVersion> {
  const input = NewVersion.parse({ text, note });
  for (let attempt = 0; ; attempt++) {
    const [row] = await query(
      `insert into prompts (name, version, text, note, share)
       select $1, coalesce(max(version), 0) + 1, $2, $3, 0
       from prompts where name = $1
       on conflict (tenant, name, version) do nothing
       returning ${COLUMNS}`,
      [name, input.text, input.note],
    );
    if (row) return PromptVersion.parse(row);
    if (attempt === 4) throw new Error(`Could not add a version of ${name}.`);
  }
}

/** A request the prompts can't take, with a message for the person. */
export class PromptError extends Error {
  name = "PromptError";
}

/** The traffic split: each version's share, as whole percentages. */
export const Shares = z
  .record(z.string().regex(/^\d+$/), z.number().int().min(0).max(100))
  .refine(
    (shares) => Object.values(shares).reduce((sum, s) => sum + s, 0) === 100,
    {
      error: (issue) => {
        const sum = Object.values(issue.input as Record<string, number>).reduce(
          (total, s) => total + s,
          0,
        );
        return `The shares add up to ${sum}. They must add up to 100.`;
      },
    },
  );

/**
 * Sets the split. Every version named must exist, and the shares must add up
 * to 100; a version left out gets none. All shares are written in one
 * statement, so no reader sees a split that doesn't add up.
 */
export async function setShares(
  name: string,
  shares: Record<number | string, number>,
): Promise<void> {
  const split = Shares.parse(
    Object.fromEntries(
      Object.entries(shares).map(([version, share]) => [version, share]),
    ),
  );
  const known = new Set((await versions(name)).map((v) => v.version));
  const missing = Object.keys(split).filter((v) => !known.has(Number(v)));
  if (missing.length > 0) {
    throw new PromptError(`${name} has no version ${missing.join(", ")}.`);
  }
  const listed = Object.entries(split);
  await query(
    `update prompts p set share = coalesce(
       (select s.share from unnest($2::int[], $3::int[]) as s(version, share)
        where s.version = p.version),
       0)
     where p.name = $1`,
    [name, listed.map(([v]) => Number(v)), listed.map(([, s]) => s)],
  );
}

/** 32-bit FNV-1a over the string's UTF-8 bytes. */
export function fnv1a(text: string): number {
  let hash = 2166136261;
  for (const byte of new TextEncoder().encode(text)) {
    hash ^= byte;
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Which of 100 buckets a caller falls in. */
export const bucketOf = (caller: string) => fnv1a(caller) % 100;

/**
 * The version a bucket lands on: the versions with traffic, in order, each
 * covering as many buckets as its share.
 */
export function pick<T extends { version: number; share: number }>(
  all: T[],
  bucket: number,
): T | undefined {
  const live = all
    .filter((v) => v.share > 0)
    .sort((a, b) => a.version - b.version);
  let edge = 0;
  for (const version of live) {
    edge += version.share;
    if (bucket < edge) return version;
  }
  // Shares always add up to 100, so this is only a guard.
  return live.at(-1);
}

export type LivePrompt = PromptVersion & {
  /** name@version, as the trace records it. */
  label: string;
};

/**
 * The version of a prompt this caller gets. The first call seeds version 1
 * from the code, with all the traffic; two first calls at once still seed
 * it once.
 */
export async function promptOf(
  name: string,
  caller: string,
  seed: string,
): Promise<LivePrompt> {
  let all = await versions(name);
  if (all.length === 0) {
    await query(
      `insert into prompts (name, version, text, note, share)
       values ($1, 1, $2, 'Seeded from the code', 100)
       on conflict (tenant, name, version) do nothing`,
      [name, seed],
    );
    all = await versions(name);
  }
  // setShares keeps the shares at 100, so every bucket lands on a version
  // with traffic. Only a table edited by hand gets here without one, and
  // then it's version 1, the seed (versions are newest first).
  const chosen = pick(all, bucketOf(caller)) ?? all.at(-1)!;
  return { ...chosen, label: `${name}@${chosen.version}` };
}
