import { type NextRequest, NextResponse } from "next/server";

import { METHOD_HEADER } from "@/lib/analytics";
import { VISITOR_COOKIE } from "@/lib/visitor";
import { hasRequest } from "@/lib/requests";

/** A year, in seconds. */
const ONE_YEAR = 60 * 60 * 24 * 365;

// Every page, but not API routes, Next.js's own files or the site icon.
export const config = {
  matcher: ["/((?!api|_next|favicon\\.ico|icon\\.svg).*)"],
};

export async function proxy(request: NextRequest) {
  // A visitor without the cookie gets a new id. It goes on the request too, so
  // the page rendering this first visit already sees it.
  const visitor = request.cookies.get(VISITOR_COOKIE)?.value;
  const id = visitor ?? crypto.randomUUID();
  if (!visitor) request.cookies.set(VISITOR_COOKIE, id);
  // Always overwritten, so a client can't send its own value.
  request.headers.set(METHOD_HEADER, request.method);

  const response = (await isUnknownRequest(request))
    ? NextResponse.rewrite(new URL("/_not-found", request.url), {
        status: 404,
      })
    : NextResponse.next({ request: { headers: request.headers } });

  if (!visitor) {
    response.cookies.set(VISITOR_COOKIE, id, {
      httpOnly: true,
      sameSite: "lax",
      secure: request.nextUrl.protocol === "https:",
      path: "/",
      maxAge: ONE_YEAR,
    });
  }
  return response;
}

// The detail page streams after the shell, which fixes the status at 200.
// Checking the id here, before rendering starts, lets an unknown id answer 404.
async function isUnknownRequest(request: NextRequest): Promise<boolean> {
  const match = /^\/requests\/([^/]+)$/.exec(request.nextUrl.pathname);
  if (!match || match[1] === "new") return false;
  return !(await hasRequest(match[1]));
}
