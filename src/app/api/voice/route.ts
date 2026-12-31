import {
  type BadRequest,
  PostRequest,
  type PostResponse,
  type VoiceFailed,
} from "@/app/api/voice/types";
import { callName, publish } from "@/lib/calls";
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

  // The app tells the team what was said, not the page, which could make it
  // up. In parallel with the model, so the caller doesn't wait for it.
  const { turns, call } = body.data;
  const tell = async (role: "caller" | "workbot", text: string) => {
    if (call) await publish({ type: "turn", call: callName(call), role, text });
  };
  const told = tell("caller", turns.at(-1)!.text);

  let reply: VoiceReply;
  try {
    reply = await withTrace({ caller: "api", name: "voice" }, () =>
      voiceTurn(turns, modelFor("chat")),
    );
  } catch {
    await told;
    return Response.json(
      {
        error: "WorkBot couldn't answer just now. Try again, or type it.",
      } satisfies VoiceFailed,
      { status: 502 },
    );
  }

  const { say, request: filed } = reply;
  await told;
  await tell("workbot", say);
  if (!filed) return Response.json({ say } satisfies PostResponse);

  // 201: this turn created the request.
  return Response.json(
    {
      say,
      request: { id: filed.id, title: filed.title, team: filed.team },
    } satisfies PostResponse,
    { status: 201 },
  );
}
