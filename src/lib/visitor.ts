import { cookies } from "next/headers";

/** The cookie src/proxy.ts sets, holding each visitor's id. */
export const VISITOR_COOKIE = "visitor";

/**
 * Who is asking: the visitor cookie's value, until sign-in arrives. Returns
 * undefined for a request without the cookie, such as an API call (the proxy
 * skips /api), and never invents an id: a caller without one gets no memory,
 * rather than a bucket shared with strangers.
 *
 * Call it from a Server Component, a Server Function or a Route Handler.
 */
export async function visitorId(): Promise<string | undefined> {
  return (await cookies()).get(VISITOR_COOKIE)?.value || undefined;
}

/**
 * The same id, read from a Request's Cookie header, for code that holds the
 * request itself, such as the rate limiter.
 */
export function visitorIdOf(request: Request): string | undefined {
  for (const pair of (request.headers.get("cookie") ?? "").split(";")) {
    const [name, ...value] = pair.trim().split("=");
    if (name === VISITOR_COOKIE) return value.join("=") || undefined;
  }
  return undefined;
}
