import { userOf } from "@/lib/auth";
import { query } from "@/lib/db";
import { RATE_LIMIT_PER_HOUR } from "@/lib/env";
import { visitorIdOf } from "@/lib/visitor";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

/**
 * Who a paid request counts against: the signed-in user or service, or else
 * the visitor cookie, or else the caller's address. The prefixes keep the
 * kinds of key from ever colliding.
 */
export async function callerKey(request: Request): Promise<string> {
  const user = await userOf(request.headers);
  if (user) return userKey(user);
  const visitor = visitorIdOf(request);
  return visitor ? `visitor:${visitor}` : addressOf(request.headers);
}

/** A signed-in caller's key, the same from an action and from a route. */
export const userKey = ({ id }: { id: string }) => `user:${id}`;

/** The caller's address. Vercel sets the header; the client comes first. */
export function addressOf(from: Headers): string {
  const ip = from.get("x-forwarded-for")?.split(",")[0]?.trim();
  return `ip:${ip || "unknown"}`;
}

export type Hit = { allowed: boolean; count: number; retryAfter: number };

/**
 * Counts one request for a key in the current window (an hour unless `per`
 * says otherwise) and says whether it is within the limit. One statement increments and reads the
 * count, so two requests at once cannot both slip through, and the count
 * lives in Postgres, so it holds across server instances and restarts.
 */
export async function hit(
  key: string,
  limit = RATE_LIMIT_PER_HOUR,
  now = new Date(),
  per = HOUR,
): Promise<Hit> {
  const start = new Date(Math.floor(now.getTime() / per) * per);
  const [row] = await query<{ count: number }>(
    `insert into rate_limits (key, window_start, count) values ($1, $2, 1)
     on conflict (tenant, key, window_start)
       do update set count = rate_limits.count + 1
     returning count`,
    [key, start.toISOString()],
  );
  // The first request of a window clears windows older than a day.
  if (row.count === 1) {
    await query("delete from rate_limits where window_start < $1", [
      new Date(start.getTime() - 24 * HOUR).toISOString(),
    ]);
  }
  const retryAfter = Math.ceil((start.getTime() + per - now.getTime()) / 1000);
  return { allowed: row.count <= limit, count: row.count, retryAfter };
}

/** The message the chat and the generator show when the limit is reached. */
export const TOO_MANY_REQUESTS =
  "Too many requests. You have reached this hour's limit; try again later.";

/**
 * A limit of its own, counted under its own key: `limit` requests `per` ms.
 * `message` is the 429 text when it's refused; without one, the hourly text.
 */
export type Limit = {
  scope: string;
  limit: number;
  per: number;
  message?: string;
};

/**
 * The chat's short window, on top of the hourly limit: 20 messages per
 * visitor per 5 minutes, so a burst can't spend the hour's allowance at once.
 */
export const CHAT_BURST: Limit = {
  scope: "chat",
  limit: 20,
  per: 5 * MINUTE,
  message:
    "Too many requests. You have reached the limit of 20 messages per 5 minutes; try again in a few minutes.",
};

/** Attempts to sign in: a person needs a few, a guesser needs far more. */
export const SIGN_IN = {
  scope: "sign-in",
  limit: 20,
  per: 5 * MINUTE,
  message: "Too many attempts. Try again in a few minutes.",
} satisfies Limit;

/** Codes sent from one phone or Slack account: right or wrong, all count. */
export const LINK_ATTEMPTS = {
  scope: "link",
  limit: 5,
  per: 10 * MINUTE,
  message: "Too many codes. Try again in a few minutes.",
} satisfies Limit;

/** Codes one person can make. */
export const LINK_CODES = {
  scope: "link-code",
  limit: 10,
  per: HOUR,
  message: "You've made too many codes. Try again later.",
} satisfies Limit;

/**
 * Checks a paid request against its caller's limit. Returns the 429 response
 * to send when the caller is over it, or undefined to go on. Call it after
 * validation, so invalid requests don't count, and before any model call, so
 * a refused request costs nothing. Without a limit it's the caller's hourly
 * one; with one, that limit, counted separately.
 */
export async function rateLimited(
  request: Request,
  limit?: Limit,
): Promise<Response | undefined> {
  const { allowed, retryAfter } = limit
    ? await hit(
        `${limit.scope}:${await callerKey(request)}`,
        limit.limit,
        new Date(),
        limit.per,
      )
    : await hit(await callerKey(request));
  if (allowed) return undefined;
  return Response.json(
    { error: limit?.message ?? TOO_MANY_REQUESTS },
    { status: 429, headers: { "Retry-After": String(retryAfter) } },
  );
}
