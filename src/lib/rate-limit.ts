import { query } from "@/lib/db";
import { RATE_LIMIT_PER_HOUR } from "@/lib/env";
import { visitorIdOf } from "@/lib/visitor";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

/**
 * Who a paid request counts against: the visitor cookie, or the caller's IP
 * address when there is none, as for an API call. The prefixes keep the two
 * kinds of key from ever colliding.
 */
export function callerKey(request: Request): string {
  const visitor = visitorIdOf(request);
  if (visitor) return `visitor:${visitor}`;
  // Vercel sets x-forwarded-for; its first entry is the client.
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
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
        `${limit.scope}:${callerKey(request)}`,
        limit.limit,
        new Date(),
        limit.per,
      )
    : await hit(callerKey(request));
  if (allowed) return undefined;
  return Response.json(
    { error: limit?.message ?? TOO_MANY_REQUESTS },
    { status: 429, headers: { "Retry-After": String(retryAfter) } },
  );
}
