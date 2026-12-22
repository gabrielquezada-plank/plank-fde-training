import { io } from "next/cache";
import { z } from "zod";

import { query } from "@/lib/db";
import { McpToolError, type McpConnection } from "@/lib/mcp";

/**
 * The local copy of the customer's tickets. sync-tickets pulls what changed
 * since the newest row already stored and upserts it, so a closure overwrites
 * its row; searches read the copy, never the vendor. An issue deleted at the
 * vendor stays here until a full pull clears it, which isn't built.
 */

/** A timestamp as either driver returns it, as an ISO string. */
const Timestamp = z
  .union([z.iso.datetime({ offset: true }), z.date()])
  .transform((value) =>
    typeof value === "string"
      ? new Date(value).toISOString()
      : value.toISOString(),
  );

/** Where the tickets come from; a second system is a second source. */
export const SOURCE = "github";

/** One issue as GitHub's MCP server lists it, with only the fields we keep. */
const Issue = z.object({
  number: z.number().int().positive(),
  title: z.string(),
  body: z.string().default(""),
  state: z
    .string()
    .transform((s) => s.toLowerCase())
    .pipe(z.enum(["open", "closed"])),
  assignees: z.array(z.string()).default([]),
  labels: z.array(z.string()).default([]),
  updated_at: z.iso.datetime({ offset: true }),
});
type Issue = z.infer<typeof Issue>;

const IssuePage = z.object({
  issues: z.array(Issue),
  pageInfo: z.object({
    hasNextPage: z.boolean(),
    endCursor: z.string().nullish(),
  }),
});

/** A ticket in the copy, the one shape every source maps to. */
export type Ticket = {
  id: string;
  source: string;
  number: number;
  title: string;
  body: string;
  state: "open" | "closed";
  assignee: string | null;
  labels: string[];
  link: string;
  updatedAt: string;
};

/** The most issues one page asks for: the server's limit. */
const PER_PAGE = 100;

/**
 * The issues of owner/repo changed at or after since (all of them without
 * it), oldest change first, one page at a time, following the cursor.
 */
export async function* issuePages(
  mcp: McpConnection,
  repository: string,
  options: { since?: string; perPage?: number } = {},
): AsyncGenerator<Issue[]> {
  const [owner, repo] = repository.split("/");
  let after: string | undefined;
  do {
    const text = await mcp.call("list_issues", {
      owner,
      repo,
      orderBy: "UPDATED_AT",
      direction: "ASC",
      perPage: options.perPage ?? PER_PAGE,
      ...(options.since ? { since: options.since } : {}),
      ...(after ? { after } : {}),
    });
    const page = IssuePage.parse(JSON.parse(text));
    yield page.issues;
    after = page.pageInfo.hasNextPage
      ? (page.pageInfo.endCursor ?? undefined)
      : undefined;
  } while (after);
}

/**
 * The newest change already copied from this repository, or null before
 * any: the cursor is per repository, so a new one starts with a full pull.
 */
async function newestChange(repository: string): Promise<string | null> {
  const rows = await query(
    `select max(updated_at) as newest from tickets
     where source = $1 and starts_with(id, $2)`,
    [SOURCE, `${repository}#`],
  );
  return Timestamp.nullable().parse(rows[0].newest);
}

/**
 * Pulls what changed since the newest stored change (everything, the first
 * time), upserts each issue, and records the pull, even when nothing came.
 * since is inclusive, so the newest row comes again; the upsert makes that
 * harmless.
 */
export async function pullTickets(
  mcp: McpConnection,
  repository: string,
  options: { perPage?: number } = {},
): Promise<{ since: string | null; count: number }> {
  const since = await newestChange(repository);
  let count = 0;
  for await (const issues of issuePages(mcp, repository, {
    since: since ?? undefined,
    perPage: options.perPage,
  })) {
    for (const issue of issues) {
      await query(
        `insert into tickets
           (id, source, number, title, body, state, assignee, labels, link, updated_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8::text::jsonb, $9, $10)
         on conflict (id) do update set
           title = excluded.title, body = excluded.body, state = excluded.state,
           assignee = excluded.assignee, labels = excluded.labels,
           link = excluded.link, updated_at = excluded.updated_at`,
        [
          `${repository}#${issue.number}`,
          SOURCE,
          issue.number,
          issue.title,
          issue.body,
          issue.state,
          issue.assignees[0] ?? null,
          JSON.stringify(issue.labels),
          `https://github.com/${repository}/issues/${issue.number}`,
          issue.updated_at,
        ],
      );
      count++;
    }
  }
  await query(
    `insert into syncs (source, pulled_at, since, count) values ($1, now(), $2, $3)
     on conflict (source) do update set
       pulled_at = excluded.pulled_at, since = excluded.since, count = excluded.count`,
    [SOURCE, since, count],
  );
  return { since, count };
}

const TicketRow = z
  .object({
    id: z.string(),
    source: z.string(),
    number: z.number().int(),
    title: z.string(),
    body: z.string(),
    state: z.enum(["open", "closed"]),
    assignee: z.string().nullable(),
    // jsonb: both drivers return it parsed, so this checks its shape only.
    labels: z.array(z.string()),
    link: z.string(),
    updated_at: Timestamp,
  })
  .transform(({ updated_at, ...row }): Ticket => ({
    ...row,
    updatedAt: updated_at,
  }));

/** Every ticket in the copy, the latest change first. */
export async function listTickets(): Promise<Ticket[]> {
  await io();
  const rows = await query(
    `select * from tickets order by updated_at desc, id`,
  );
  return z.array(TicketRow).parse(rows);
}

/**
 * The tickets whose title or body holds every word, the latest change first.
 * No words, no tickets.
 */
export async function findTickets(words: string): Promise<Ticket[]> {
  const terms = words.split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [];
  const params = terms.map((t) => `%${t.replace(/[\\%_]/g, "\\$&")}%`);
  const where = params
    .map(
      (_, i) =>
        `(title ilike $${i + 1} escape '\\' or body ilike $${i + 1} escape '\\')`,
    )
    .join(" and ");
  const rows = await query(
    `select * from tickets where ${where} order by updated_at desc, id limit 20`,
    params,
  );
  return z.array(TicketRow).parse(rows);
}

/** The source's last pull: when, from which change, how many rows. */
export async function lastSync(
  source = SOURCE,
): Promise<{ pulledAt: string; since: string | null; count: number } | null> {
  await io();
  const rows = await query(
    `select pulled_at, since, count from syncs where source = $1`,
    [source],
  );
  if (rows.length === 0) return null;
  const row = z
    .object({
      pulled_at: Timestamp,
      since: Timestamp.nullable(),
      count: z.number().int(),
    })
    .parse(rows[0]);
  return { pulledAt: row.pulled_at, since: row.since, count: row.count };
}

/** What a write to the ticketing system made: the issue and a link. */
export type Written = { number: number; link: string };

/**
 * How a write under a key went: made now; found at the vendor after a crash
 * or a lost response; repeated from the record; or still in flight.
 */
export type Once =
  | ({ outcome: "made" | "found" | "repeat" } & Written)
  | { outcome: "in_flight" };

/** A claim with no result after this long is stale, and may be taken over. */
export const STALE_MINUTES = 5;
/** How far before the first claim the look starts, for clock skew. */
const SKEW_MS = 60 * 60 * 1000;

const Claim = z.object({
  created_at: Timestamp,
  link: z.string().nullable(),
  number: z.number().int().nullable(),
  stale: z.boolean(),
});

/**
 * Runs write at most once per kind and key. It claims the key first, with
 * an insert that only one caller can win, so 2 calls at once make one write.
 * A repeated key gets the recorded result, or hears the write is in flight.
 * When its own record can't be trusted (a write that threw, or a claim with
 * no result after STALE_MINUTES), it looks at the vendor with find, from an
 * hour before the first claim, and writes only when nothing is there. A
 * write the server refused, leaving nothing, gives the key back; one that
 * timed out keeps its claim until it goes stale.
 */
export async function once(
  kind: "ticket" | "comment",
  key: string,
  write: () => Promise<Written>,
  find: (since: Date) => Promise<Written | null>,
): Promise<Once> {
  const record = async (written: Written) => {
    await query(
      `update filings set number = $3, link = $4, done_at = now()
       where kind = $1 and key = $2 and link is null`,
      [kind, key, written.number, written.link],
    );
  };
  const look = async () => {
    const [row] = await query(
      `select created_at from filings where kind = $1 and key = $2`,
      [kind, key],
    );
    const first = Date.parse(Timestamp.parse(row.created_at));
    return find(new Date(first - SKEW_MS));
  };
  const attempt = async (): Promise<Once> => {
    try {
      const written = await write();
      await record(written);
      return { outcome: "made", ...written };
    } catch (error) {
      const found = await look();
      if (found) {
        await record(found);
        return { outcome: "found", ...found };
      }
      // The server said the write failed, so nothing is still running: give
      // the key back. After a timeout or a lost connection the write may
      // still land, so the claim stays and goes stale, and the next attempt
      // looks again before it writes.
      if (error instanceof McpToolError) {
        await query(
          `delete from filings where kind = $1 and key = $2 and link is null`,
          [kind, key],
        );
      }
      throw error;
    }
  };

  const claimed = await query(
    `insert into filings (kind, key) values ($1, $2)
     on conflict (kind, key) do nothing returning key`,
    [kind, key],
  );
  if (claimed.length > 0) return attempt();

  const [row] = await query(
    `select created_at, link, number,
       claimed_at < now() - make_interval(mins => $3) as stale
     from filings where kind = $1 and key = $2`,
    [kind, key, STALE_MINUTES],
  );
  const claim = Claim.parse(row);
  if (claim.link !== null && claim.number !== null) {
    return { outcome: "repeat", number: claim.number, link: claim.link };
  }
  if (!claim.stale) return { outcome: "in_flight" };

  const found = await look();
  if (found) {
    await record(found);
    return { outcome: "found", ...found };
  }
  const taken = await query(
    `update filings set claimed_at = now()
     where kind = $1 and key = $2 and link is null
       and claimed_at < now() - make_interval(mins => $3)
     returning key`,
    [kind, key, STALE_MINUTES],
  );
  return taken.length > 0 ? attempt() : { outcome: "in_flight" };
}
