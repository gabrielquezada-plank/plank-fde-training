import { PostRequest, type PostResponse } from "@/app/api/realtime/types";
import { authorized, issueTicket } from "@/lib/auth";
import { REALTIME_URL } from "@/lib/env";
import { permits } from "@/lib/roles";

/**
 * A pass to the live calls, for a signed-in page: its session cookie isn't
 * sent to the realtime server, which has an address of its own. Watching
 * needs the viewer role, and a call of one's own the agent role, as /voice.
 */
export async function POST(request: Request) {
  const user = await authorized(request, "viewer");
  if (user instanceof Response) return user;
  const body = PostRequest.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return Response.json({ issues: body.error.issues }, { status: 400 });
  }
  const { call } = body.data;
  if (call && !permits(user.role, "agent")) {
    return Response.json(
      { error: "This needs the agent role." },
      { status: 403 },
    );
  }
  if (!REALTIME_URL) {
    return Response.json(
      { error: "No realtime server is set up." },
      { status: 503 },
    );
  }
  const ticket = await issueTicket(request.headers, call);
  if (!ticket) {
    return Response.json(
      { error: "Live calls are for a signed-in browser, not a key." },
      { status: 403 },
    );
  }
  return Response.json({ url: REALTIME_URL, ticket } satisfies PostResponse, {
    status: 201,
  });
}
