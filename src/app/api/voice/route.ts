import {
  type BadRequest,
  PostRequest,
  type PostResponse,
  type VoiceFailed,
} from "@/app/api/voice/types";
import { track } from "@/lib/analytics";
import { rateLimited } from "@/lib/rate-limit";
import { modelFor } from "@/lib/routing";
import { withTrace } from "@/lib/tracing";
import { voiceTurn, type VoiceReply } from "@/lib/voice";
import { authorized } from "@/lib/auth";

const badRequest = (issues: BadRequest["issues"]) =>
  Response.json({ issues } satisfies BadRequest, { status: 400 });

/**
 * WorkBot's next line in a voice call, on the small model: 200 with a
 * question, or 201 with the line that files the request and its id, title
 * and team.
 */
export async function POST(request: Request) {
  const user = await authorized(request, "agent");
  if (user instanceof Response) return user;
  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return badRequest([
      {
        code: "invalid_json",
        path: [],
        message: "The body must be valid JSON.",
      },
    ]);
  }

  const body = PostRequest.safeParse(input);
  if (!body.success) {
    return badRequest(
      body.error.issues.map(({ code, path, message }) => ({
        code,
        path: path.map((p) => (typeof p === "symbol" ? String(p) : p)),
        message,
      })),
    );
  }

  // Checked before the model call, so a refused request costs nothing.
  const limited = await rateLimited(request);
  if (limited) return limited;

  let reply: VoiceReply;
  try {
    reply = await withTrace({ caller: "api", name: "voice" }, () =>
      voiceTurn(body.data.turns, modelFor("chat")),
    );
  } catch {
    return Response.json(
      {
        error: "WorkBot couldn't answer just now. Try again, or type it.",
      } satisfies VoiceFailed,
      { status: 502 },
    );
  }

  const { say, request: filed } = reply;
  if (!filed) return Response.json({ say } satisfies PostResponse);

  // The form's event, so the intake funnel counts the voice line too.
  await track("request_submitted", {
    requestId: filed.id,
    team: filed.team,
    priority: filed.priority,
    channel: "voice",
  });
  // 201: this turn created the request.
  return Response.json(
    {
      say,
      request: { id: filed.id, title: filed.title, team: filed.team },
    } satisfies PostResponse,
    { status: 201 },
  );
}
