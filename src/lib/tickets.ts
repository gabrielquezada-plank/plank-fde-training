import { io } from "next/cache";
import { z } from "zod";

import { query } from "@/lib/db";
import { lagSince, logSync } from "@/lib/freshness";
import { e164 } from "@/lib/rules";
import { McpToolError, NotConnected, type McpConnection } from "@/lib/mcp";
import {
  fromIssue,
  fromLogin,
  issueLogins,
  upsertContact,
  upsertTicket,
} from "@/lib/unified";

/**
 * The local copy of the customer's tickets, in the one shape of unified.ts.
 * sync pulls what changed since the newest row already stored and
 * upserts it, so a closure overwrites its row, and the people on each issue
 * become contacts; searches read the copy, never the vendor. A webhook
 * pushes changes between pulls, and the nightly full pull drops what the
 * vendor deleted.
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

/** A page of list_issues: its issues stay raw, for fromIssue to read. */
const IssuePage = z.object({
  issues: z.array(z.unknown()),
  pageInfo: z.object({
    hasNextPage: z.boolean(),
    endCursor: z.string().nullish(),
  }),
});

/** The most issues one page asks for: the server's limit. */
const PER_PAGE = 100;

/**
 * The issues of owner/repo changed at or after since (all of them without
 * it), in one state or the server's default, oldest change first, one page
 * at a time, following the cursor.
 */
export async function* issuePages(
  mcp: McpConnection,
  repository: string,
  options: { since?: string; perPage?: number; state?: "OPEN" | "CLOSED" } = {},
): AsyncGenerator<unknown[]> {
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
      ...(options.state ? { state: options.state } : {}),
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
     where source = $1 and starts_with(key, $2)`,
    [SOURCE, `${repository}#`],
  );
  return Timestamp.nullable().parse(rows[0].newest);
}

/** The states a full pull asks for by name, rather than trust a default. */
const STATES = ["OPEN", "CLOSED"] as const;

/**
 * Pulls what changed since the newest stored change (everything, the first
 * time), upserts each issue, and records the pull, even when nothing came.
 * since is inclusive, so the newest row comes again; the upsert makes that
 * harmless, and its lag isn't logged twice. Each change logs its lag, but the
 * first pull (the backfill) doesn't: its lag is the age of old issues.
 *
 * full, the nightly reconciliation, pulls every issue, open and closed, and
 * logs what the other paths missed instead of lags: missed for each issue
 * the copy held an older version of (or none), gone for each row the system
 * no longer lists, which it drops.
 */
export async function pullTickets(
  mcp: McpConnection,
  repository: string,
  options: { perPage?: number; full?: boolean } = {},
): Promise<{
  since: string | null;
  count: number;
  missed: number;
  gone: number;
}> {
  const full = options.full ?? false;
  const since = full ? null : await newestChange(repository);
  const before = full ? await versions(repository) : new Map<string, string>();
  const seen = new Set<string>();
  let count = 0;
  let missed = 0;
  for (const state of full ? STATES : [undefined]) {
    for await (const issues of issuePages(mcp, repository, {
      since: since ?? undefined,
      perPage: options.perPage,
      state,
    })) {
      for (const raw of issues) {
        const ticket = fromIssue(raw, repository);
        seen.add(ticket.id);
        await upsertTicket(ticket);
        for (const login of issueLogins(raw)) {
          await upsertContact(fromLogin(login));
        }
        count++;
        if (full) {
          const stored = before.get(ticket.id);
          if (stored === undefined || stored < ticket.updatedAt) {
            await logSync("missed", ticket.id);
            missed++;
          }
        } else if (since !== null && ticket.updatedAt !== since) {
          await logSync("pull", ticket.id, lagSince(ticket.updatedAt));
        }
      }
    }
  }
  let gone = 0;
  for (const id of before.keys()) {
    if (seen.has(id)) continue;
    await query("delete from tickets where id = $1", [id]);
    await logSync("gone", id);
    gone++;
  }
  // The last pull's record is the 15-minute pull's; a full pull logs its
  // findings in sync_log instead.
  if (!full)
    await query(
      `insert into syncs (source, pulled_at, since, count) values ($1, now(), $2, $3)
     on conflict (tenant, source) do update set
       pulled_at = excluded.pulled_at, since = excluded.since, count = excluded.count`,
      [SOURCE, since, count],
    );
  return { since, count, missed, gone };
}

/** Each stored ticket of the repository, by id, with its version. */
async function versions(repository: string): Promise<Map<string, string>> {
  const rows = await query(
    `select id, updated_at from tickets
     where source = $1 and starts_with(key, $2)`,
    [SOURCE, `${repository}#`],
  );
  return new Map(
    z
      .array(z.object({ id: z.string(), updated_at: Timestamp }))
      .parse(rows)
      .map((row) => [row.id, row.updated_at]),
  );
}

/** What the rules changed on a stored record. */
const Applied = z.array(
  z.object({
    rule: z.string(),
    field: z.string(),
    from: z.unknown(),
    to: z.unknown(),
  }),
);

const TicketRow = z
  .object({
    id: z.string(),
    source: z.enum(["github", "workbot"]),
    key: z.string(),
    title: z.string(),
    body: z.string(),
    state: z.enum(["open", "closed"]),
    assignee: z.string().nullable(),
    // jsonb: both drivers return it parsed, so this checks its shape only.
    labels: z.array(z.string()),
    team: z.string().nullable(),
    link: z.string(),
    raw: z.unknown(),
    applied: Applied,
    updated_at: Timestamp,
  })
  .transform(({ updated_at, ...row }) => ({ ...row, updatedAt: updated_at }));
/** A stored ticket: the one shape, plus what the rules changed. */
export type StoredTicket = z.output<typeof TicketRow>;

/** Every ticket in the copy, the latest change first. */
export async function listTickets(): Promise<StoredTicket[]> {
  await io();
  const rows = await query(
    `select * from tickets order by updated_at desc, id`,
  );
  return z.array(TicketRow).parse(rows);
}

/**
 * A where clause that every word matches in one of the columns, and its
 * parameters, escaped for ilike. No words, no clause.
 */
function everyWord(
  words: string,
  columns: string[],
): { where: string; params: string[] } | null {
  const terms = words.split(/\s+/).filter(Boolean);
  if (terms.length === 0) return null;
  const params = terms.map((t) => `%${t.replace(/[\\%_]/g, "\\$&")}%`);
  const where = params
    .map(
      (_, i) =>
        `(${columns.map((c) => `${c} ilike $${i + 1} escape '\\'`).join(" or ")})`,
    )
    .join(" and ");
  return { where, params };
}

/**
 * The tickets whose title or body holds every word, the latest change first.
 * No words, no tickets. A question that is a ticket's number, such as "#3"
 * or "ticket 3", finds the issue of that number instead.
 */
export async function findTickets(words: string): Promise<StoredTicket[]> {
  const number = words.trim().match(/^(?:ticket\s*)?#?(\d+)$/i)?.[1];
  if (number) {
    const rows = await query(
      `select * from tickets where source = $1 and key like '%' || $2::text
       order by updated_at desc, id`,
      [SOURCE, `#${Number(number)}`],
    );
    return z.array(TicketRow).parse(rows);
  }
  const match = everyWord(words, ["title", "body"]);
  if (!match) return [];
  const rows = await query(
    `select * from tickets where ${match.where}
     order by updated_at desc, id limit 20`,
    match.params,
  );
  return z.array(TicketRow).parse(rows);
}

const ContactRow = z.object({
  id: z.string(),
  source: z.enum(["github", "document"]),
  key: z.string(),
  name: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  company: z.string().nullable(),
  raw: z.unknown(),
  applied: Applied,
});
/** A stored contact: the one shape, plus what the rules changed. */
export type StoredContact = z.output<typeof ContactRow>;

/** Every contact, the latest seen first. */
export async function listContacts(): Promise<StoredContact[]> {
  await io();
  const rows = await query(
    `select * from contacts order by updated_at desc, id`,
  );
  return z.array(ContactRow).parse(rows);
}

/**
 * The contacts whose name, email, phone or company holds every word, the
 * latest seen first. No words, no contacts. A question that is a phone
 * number, typed with spaces, dots or brackets, is matched in E.164, the form
 * the rules store phones in.
 */
export async function findContacts(words: string): Promise<StoredContact[]> {
  const phone = /^[\d\s()+.-]+$/.test(words.trim()) ? e164(words) : null;
  const match = everyWord(phone ?? words, [
    "name",
    "email",
    "phone",
    "company",
  ]);
  if (!match) return [];
  const rows = await query(
    `select * from contacts where ${match.where}
     order by updated_at desc, id limit 20`,
    match.params,
  );
  return z.array(ContactRow).parse(rows);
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
 * write the server refused, leaving nothing, or one that never connected,
 * gives the key back; one that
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
  const release = () =>
    query(`delete from filings where kind = $1 and key = $2 and link is null`, [
      kind,
      key,
    ]);
  const attempt = async (): Promise<Once> => {
    try {
      const written = await write();
      await record(written);
      return { outcome: "made", ...written };
    } catch (error) {
      // Nothing was sent, as with a refused token: give the key back, for a
      // retry with a new one, and don't look with the same connection.
      if (error instanceof NotConnected) {
        await release();
        throw error;
      }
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
        await release();
      }
      throw error;
    }
  };

  const claimed = await query(
    `insert into filings (kind, key) values ($1, $2)
     on conflict (tenant, kind, key) do nothing returning key`,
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
