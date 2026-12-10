import { query } from "@/lib/db";
import { RATE_LIMIT_PER_HOUR } from "@/lib/env";
import { visitorIdOf } from "@/lib/visitor";

const HOUR = 60 * 60 * 1000;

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
 * Counts one request for a key in the current one-hour window and says
 * whether it is within the limit. One statement increments and reads the
 * count, so two requests at once cannot both slip through, and the count
 * lives in Postgres, so it holds across server instances and restarts.
 */
export async function hit(
  key: string,
  limit = RATE_LIMIT_PER_HOUR,
  now = new Date(),
): Promise<Hit> {
  const start = new Date(Math.floor(now.getTime() / HOUR) * HOUR);
  const [row] = await query<{ count: number }>(
    `insert into rate_limits (key, window_start, count) values ($1, $2, 1)
     on conflict (key, window_start)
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
  const retryAfter = Math.ceil((start.getTime() + HOUR - now.getTime()) / 1000);
  return { allowed: row.count <= limit, count: row.count, retryAfter };
}

/** The message the chat and the generator show when the limit is reached. */
export const TOO_MANY_REQUESTS =
  "Too many requests. You have reached this hour's limit; try again later.";

/**
 * Checks a paid request against its caller's limit. Returns the 429 response
 * to send when the caller is over it, or undefined to go on. Call it after
 * validation, so invalid requests don't count, and before any model call, so
 * a refused request costs nothing.
 */
export async function rateLimited(
  request: Request,
): Promise<Response | undefined> {
  const { allowed, retryAfter } = await hit(callerKey(request));
  if (allowed) return undefined;
  return Response.json(
    { error: TOO_MANY_REQUESTS },
    { status: 429, headers: { "Retry-After": String(retryAfter) } },
  );
}
