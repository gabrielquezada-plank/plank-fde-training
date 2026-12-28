import { type NextRequest, NextResponse } from "next/server";

import { METHOD_HEADER } from "@/lib/analytics";
import { PATH_HEADER, SESSION_COOKIE, signInPath, userOf } from "@/lib/auth";
import { ENTITY_PAGES } from "@/lib/entities/pages";
import { VISITOR_COOKIE } from "@/lib/visitor";
import { hasRequest } from "@/lib/requests";

/** A year, in seconds. */
const ONE_YEAR = 60 * 60 * 24 * 365;

// Every page, but not API routes, Next.js's own files or the site icon.
export const config = {
  matcher: ["/((?!api|_next|favicon\\.ico|icon\\.svg).*)"],
};

/** The pages open to anyone, signed in as no one. */
export const PUBLIC_PAGES = [
  "/",
  "/chat",
  "/settings",
  "/sign-in",
  "/robots.txt",
  ...ENTITY_PAGES.filter((page) => page.access === "customer").map(
    ({ href }) => href,
  ),
];

export async function proxy(request: NextRequest) {
  // A visitor without the cookie gets a new id. It goes on the request too, so
  // the page rendering this first visit already sees it.
  const visitor = request.cookies.get(VISITOR_COOKIE)?.value;
  const id = visitor ?? crypto.randomUUID();
  if (!visitor) request.cookies.set(VISITOR_COOKIE, id);
  const path = request.nextUrl.pathname + request.nextUrl.search;
  // Always overwritten, so a client can't send its own value.
  request.headers.set(METHOD_HEADER, request.method);
  request.headers.set(PATH_HEADER, path);

  const response = await answer(request, path);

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

/**
 * Sign-in for a visit with no session to an employee page, a 404 for an
 * unknown request, or else the page. Only the cookie's presence is checked:
 * each page and action checks the session itself.
 */
async function answer(request: NextRequest, path: string) {
  const { pathname } = request.nextUrl;
  // A redirected POST would stay a POST, and reach sign-in as an action.
  const signIn = () =>
    request.method === "POST"
      ? NextResponse.next({ request: { headers: request.headers } })
      : NextResponse.redirect(new URL(signInPath(path), request.url));
  if (
    !PUBLIC_PAGES.includes(pathname) &&
    !request.cookies.has(SESSION_COOKIE)
  ) {
    return signIn();
  }

  // The detail page streams after the shell, which fixes the status at 200.
  // Checking the id here, before rendering starts, lets an unknown id answer
  // 404. That tells which ids exist, so only a real user gets the answer.
  const requestId = /^\/requests\/([^/]+)$/.exec(pathname)?.[1];
  if (requestId && requestId !== "new") {
    if (!(await userOf(request.headers))) return signIn();
    if (!(await hasRequest(requestId))) {
      return NextResponse.rewrite(new URL("/_not-found", request.url), {
        status: 404,
      });
    }
  }
  return NextResponse.next({ request: { headers: request.headers } });
}
