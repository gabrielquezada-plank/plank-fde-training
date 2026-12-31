// Who is calling, and what they may do. A caller proves who they are with a
// key: a service sends it on each request, and a person exchanges it for a
// session at /sign-in. Only hashes are stored, so the tables sign nobody in.
// Every protected page, action and route asks here, close to the data; the
// redirect in src/proxy.ts is a courtesy, not the check.

import { createHash, randomBytes } from "node:crypto";

import { headers } from "next/headers";
import { forbidden, redirect } from "next/navigation";
import { cache } from "react";
import { z } from "zod";

import { query } from "@/lib/db";
import { NewUser, permits, type Role, User } from "@/lib/roles";
import { cookieOf } from "@/lib/visitor";

/** The cookie that holds a session's token. */
export const SESSION_COOKIE = "session";
/** How long a session lasts, in seconds: 7 days. */
export const SESSION_SECONDS = 60 * 60 * 24 * 7;
/** src/proxy.ts sets this to the page's path, to return to after sign-in. */
export const PATH_HEADER = "x-workbot-path";

/** 32 random bytes: too many to guess, so a fast hash is enough to store. */
const secret = () => randomBytes(32).toString("base64url");
const hashOf = (value: string) =>
  createHash("sha256").update(value).digest("hex");

/** Adds a person or a service. A name is taken once per customer. */
export async function createUser(input: NewUser): Promise<User> {
  const { name, kind, role } = NewUser.parse(input);
  const [row] = await query(
    `insert into users (name, kind, role) values ($1, $2, $3)
     on conflict (tenant, name) do nothing
     returning id, name, kind, role`,
    [name, kind, role],
  );
  if (!row) throw new NameTaken(`There is already a user named ${name}.`);
  return User.parse(row);
}

export class NameTaken extends Error {}

/**
 * A new key for a user, beside the ones they have. This is the only time the
 * key exists in the clear: the table keeps its hash and last 4 characters.
 */
export async function issueKey(userId: string): Promise<string> {
  const key = `wb_${secret()}`;
  const rows = await query(
    `insert into keys (user_id, hash, last4)
     select id, $2, $3 from users where id = $1 returning id`,
    [z.uuid().parse(userId), hashOf(key), key.slice(-4)],
  );
  if (rows.length === 0) throw new Error("There is no user with that id.");
  return key;
}

/** Ends a key and every session it started. Whether there was one to end. */
export async function revokeKey(id: string): Promise<boolean> {
  const rows = await query(
    `update keys set revoked_at = now()
     where id = $1 and revoked_at is null returning id`,
    [z.uuid().parse(id)],
  );
  return rows.length > 0;
}

/** Exchanges a key for a session's token; undefined when the key isn't live. */
export async function startSession(key: string): Promise<string | undefined> {
  await query("delete from sessions where expires_at < now()");
  const token = secret();
  const rows = await query(
    `insert into sessions (hash, key_id, expires_at)
     select $1, id, now() + make_interval(secs => $2)
     from keys where hash = $3 and revoked_at is null returning key_id`,
    [hashOf(token), SESSION_SECONDS, hashOf(key)],
  );
  return rows.length > 0 ? token : undefined;
}

export async function endSession(token: string): Promise<void> {
  await query("delete from sessions where hash = $1", [hashOf(token)]);
}

/**
 * Whoever a request's headers prove: the owner of the bearer key, or else of
 * the session in the cookie. A revoked key proves nobody, and neither does
 * its session or an expired one. The key's last use is kept to the minute.
 */
export async function userOf(from: Headers): Promise<User | undefined> {
  const authorization = from.get("authorization");
  const bearer = authorization && /^Bearer (\S+)$/i.exec(authorization)?.[1];
  const session = authorization ? undefined : cookieOf(from, SESSION_COOKIE);
  const proof = bearer || session;
  if (!proof) return undefined;
  const rows = await query(
    `with found as (
       select id, user_id from keys
       where revoked_at is null and ${
         bearer
           ? "hash = $1"
           : "id = (select key_id from sessions where hash = $1 and expires_at > now())"
       }
     ), used as (
       update keys set last_used_at = now() where id in (select id from found)
         and coalesce(last_used_at < now() - interval '1 minute', true)
     )
     select u.id, u.name, u.kind, u.role
     from users u join found on found.user_id = u.id`,
    [hashOf(proof)],
  );
  return rows[0] && User.parse(rows[0]);
}

/** How long a pass to the live calls works, once. */
const TICKET_SECONDS = 60;

/**
 * A pass to the realtime server, for the session in the cookie, and for one
 * call when the page is its caller's. Undefined without a live session.
 */
export async function issueTicket(
  from: Headers,
  call?: string,
): Promise<string | undefined> {
  const session = cookieOf(from, SESSION_COOKIE);
  if (!session) return undefined;
  await query("delete from realtime_tickets where expires_at < now()");
  const ticket = secret();
  const rows = await query(
    `insert into realtime_tickets (hash, session, call, expires_at)
     select $1, hash, $3::uuid, now() + make_interval(secs => $4)
     from sessions where hash = $2 and expires_at > now() returning hash`,
    [hashOf(ticket), hashOf(session), call ?? null, TICKET_SECONDS],
  );
  return rows.length > 0 ? ticket : undefined;
}

/** Uses a pass up: whose session it is for, by its hash, and which call. */
export async function redeemTicket(
  ticket: string,
): Promise<{ session: string; call: string | null } | undefined> {
  const [row] = await query<{ session: string; call: string | null }>(
    `with used as (
       delete from realtime_tickets where hash = $1
       returning session, call, expires_at
     ) select session, call from used where expires_at > now()`,
    [hashOf(ticket)],
  );
  return row;
}

/** Who a session belongs to now, for a connection that outlives a request. */
export async function sessionUser(session: string): Promise<User | undefined> {
  const [row] = await query(
    `select u.id, u.name, u.kind, u.role
     from sessions s join keys k on k.id = s.key_id
       join users u on u.id = k.user_id
     where s.hash = $1 and s.expires_at > now() and k.revoked_at is null`,
    [session],
  );
  return row && User.parse(row);
}

/** The signed-in user, looked up once per render. */
export const currentUser = cache(async () => userOf(await headers()));

/**
 * The caller of a page or a Server Action, who must have the role. Without a
 * user it goes to sign-in and back; with too low a role it gets
 * the 403 page (a page that already streams keeps its 200 status). Call
 * it first, outside any try: it throws to stop.
 */
export async function requireUser(role: Role): Promise<User> {
  const user = await currentUser();
  if (!user) redirect(signInPath((await headers()).get(PATH_HEADER) ?? "/"));
  if (!permits(user.role, role)) forbidden();
  return user;
}

/**
 * The caller of a route, who must have the role, or the response to send
 * instead: 401 without a user, 403 with too low a role.
 */
export async function authorized(
  request: Request,
  role: Role,
): Promise<User | Response> {
  const user = await userOf(request.headers);
  if (!user) {
    return Response.json(
      { error: "Sign in, or send a key as a bearer token." },
      { status: 401, headers: { "WWW-Authenticate": "Bearer" } },
    );
  }
  if (!permits(user.role, role)) {
    return Response.json(
      { error: `This needs the ${role} role.` },
      { status: 403 },
    );
  }
  return user;
}

export const signInPath = (next: string) =>
  `/sign-in?next=${encodeURIComponent(next)}`;

/**
 * Where to go after sign-in: the path asked for, only when it stays on this
 * site. A browser reads /\host and //host as another site, so the path is
 * resolved as a browser would, and resolved again, since /.//host becomes
 * //host the first time.
 */
export function safeNext(next: unknown): string {
  const home = "/requests";
  const site = "http://site.invalid";
  if (typeof next !== "string" || !URL.canParse(next, site)) return home;
  const { origin, pathname, search } = new URL(next, site);
  const stays = origin === site && !pathname.startsWith("//");
  return stays && next.startsWith("/") ? pathname + search : home;
}

const at = z.date().nullable();
const UserRow = User.extend({
  keys: z.array(z.object({ id: z.uuid(), last4: z.string(), usedAt: at })),
});
export type UserRow = z.infer<typeof UserRow>;

/** Everyone, by name, each with their live keys, oldest first. */
export async function listUsers(): Promise<UserRow[]> {
  const [users, keys] = await Promise.all([
    query("select id, name, kind, role from users order by lower(name)"),
    query(
      `select id, user_id as "userId", last4, last_used_at as "usedAt"
       from keys where revoked_at is null order by created_at`,
    ),
  ]);
  return users.map((user) =>
    UserRow.parse({
      ...user,
      keys: keys.filter(({ userId }) => userId === user.id),
    }),
  );
}
