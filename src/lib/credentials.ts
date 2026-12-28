import { z } from "zod";

import { query } from "@/lib/db";
import { CUSTOMER } from "@/lib/env";
import { isCurrent, open, seal } from "@/lib/secrets";

/**
 * The tokens people connect, so that work done for them carries their name at
 * the provider. Each is sealed (src/lib/secrets.ts) and opened only for the
 * call that needs it. What a token may do is its own scope: sealing it
 * doesn't narrow that.
 */

/** The providers a person can connect. */
export type Provider = "github";

/** A GitHub token, fine-grained or classic, as a person pastes it. */
export const GitHubToken = z
  .string()
  .trim()
  .regex(
    /^(github_pat_|ghp_)\w{20,250}$/,
    "That isn't a GitHub token: they start with github_pat_ or ghp_.",
  );

/** Whose secret it is, sealed with it. */
const ownerOf = (userId: string, provider: string) =>
  JSON.stringify([CUSTOMER, userId, provider]);

/** Keeps a person's token, in place of the one they had. */
export async function saveToken(
  userId: string,
  provider: Provider,
  token: string,
): Promise<void> {
  const { sealed, key } = seal(token, ownerOf(userId, provider));
  await query(
    `insert into credentials (user_id, provider, sealed, key)
     values ($1, $2, $3, $4)
     on conflict (tenant, user_id, provider) do update
       set sealed = excluded.sealed, key = excluded.key, created_at = now()`,
    [userId, provider, sealed, key],
  );
}

const Row = z.object({
  userId: z.uuid(),
  provider: z.string(),
  sealed: z.string(),
  key: z.string(),
});

/** A person's token, or undefined when they connected none. */
export async function openToken(
  userId: string,
  provider: Provider,
): Promise<string | undefined> {
  const [row] = await query(
    `select user_id as "userId", provider, sealed, key from credentials
     where user_id = $1 and provider = $2`,
    [userId, provider],
  );
  return row && open(Row.parse(row), ownerOf(userId, provider));
}

/**
 * Deletes WorkBot's copy of a token; whether there was one. The token itself
 * lives until its owner deletes it at the provider.
 */
export async function revokeToken(
  userId: string,
  provider: Provider,
): Promise<boolean> {
  const rows = await query(
    `delete from credentials where user_id = $1 and provider = $2
     returning user_id`,
    [z.uuid().parse(userId), provider],
  );
  return rows.length > 0;
}

/** Since when each person has been connected, by user id. */
export async function connections(
  provider: Provider,
): Promise<Map<string, Date>> {
  const rows = await query(
    `select user_id as "userId", created_at as since from credentials
     where provider = $1`,
    [provider],
  );
  const Connected = z.object({ userId: z.uuid(), since: z.date() });
  return new Map(
    rows.map((row) => {
      const { userId, since } = Connected.parse(row);
      return [userId, since];
    }),
  );
}

/**
 * Moves every token to the current key. One already there is skipped, and one
 * replaced meanwhile is left alone, so running it again finishes a run that
 * stopped. A token no key here opens stays as it is, and is counted.
 */
export async function resealTokens(): Promise<{
  moved: number;
  unopened: number;
}> {
  const rows = await query(
    `select user_id as "userId", provider, sealed, key from credentials`,
  );
  let moved = 0;
  let unopened = 0;
  for (const row of rows.map((r) => Row.parse(r))) {
    if (isCurrent(row)) continue;
    const owner = ownerOf(row.userId, row.provider);
    let token: string;
    try {
      token = open(row, owner);
    } catch {
      unopened++;
      continue;
    }
    const next = seal(token, owner);
    const done = await query(
      `update credentials set sealed = $1, key = $2
       where user_id = $3 and provider = $4 and sealed = $5 returning user_id`,
      [next.sealed, next.key, row.userId, row.provider, row.sealed],
    );
    moved += done.length;
  }
  return { moved, unopened };
}
