import { cookies } from "next/headers";
import { z } from "zod";

/** The cookie src/proxy.ts sets, holding each visitor's id. */
export const VISITOR_COOKIE = "visitor";

const uuid = (value: unknown) => z.uuid().safeParse(value).data;

/**
 * Which browser is asking: the visitor cookie's value, signed in or not (who
 * is asking is src/lib/auth.ts's to say). Returns
 * undefined for a request without the cookie, such as an API call (the proxy
 * skips /api), and never invents an id: a caller without one gets no memory,
 * rather than a bucket shared with strangers. A value that isn't a UUID, the
 * only kind the proxy sets, counts as none: a browser can send any cookie, and
 * memory is kept under user:<id> for people who sign in.
 *
 * Call it from a Server Component, a Server Function or a Route Handler.
 */
export async function visitorId(): Promise<string | undefined> {
  return uuid((await cookies()).get(VISITOR_COOKIE)?.value);
}

/**
 * The same id, read from a Request's Cookie header, for code that holds the
 * request itself, such as the rate limiter.
 */
export function visitorIdOf(request: Request): string | undefined {
  return uuid(cookieOf(request.headers, VISITOR_COOKIE));
}

/** A cookie's value from a request's headers; undefined when it's empty. */
export function cookieOf(from: Headers, cookie: string): string | undefined {
  for (const pair of (from.get("cookie") ?? "").split(";")) {
    const [name, ...value] = pair.trim().split("=");
    if (name === cookie) return value.join("=") || undefined;
  }
  return undefined;
}
