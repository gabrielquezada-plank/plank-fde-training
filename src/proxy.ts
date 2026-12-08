import { type NextRequest, NextResponse } from "next/server";

import { hasRequest } from "@/lib/requests";

// The detail page streams after the shell, which fixes the status at 200.
// Checking the id here, before rendering starts, lets an unknown id answer 404.
export const config = { matcher: "/requests/:id" };

export async function proxy(request: NextRequest) {
  const id = request.nextUrl.pathname.split("/")[2];
  if (id === "new" || (await hasRequest(id))) return NextResponse.next();
  return NextResponse.rewrite(new URL("/_not-found", request.url), {
    status: 404,
  });
}
