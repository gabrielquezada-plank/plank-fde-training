import {
  PostRequest,
  type BadRequest,
  type PostResponse,
  type TriageFailed,
} from "@/app/api/intake/types";
import { logError } from "@/lib/redact";
import { track } from "@/lib/analytics";
import { intake } from "@/lib/intake";
import { rateLimited } from "@/lib/rate-limit";
import type { WorkRequest } from "@/lib/request-model";
import { modelFor } from "@/lib/routing";
import { withTrace } from "@/lib/tracing";
import { authorized } from "@/lib/auth";

const badRequest = (issues: BadRequest["issues"]) =>
  Response.json({ issues } satisfies BadRequest, { status: 400 });

/** Triages a message with the small model and files it as a request. */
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

  let created: WorkRequest;
  try {
    created = await withTrace({ caller: "api", name: "intake" }, () =>
      intake(body.data.message, modelFor("triage")),
    );
  } catch (error) {
    logError("POST /api/intake:", error);
    return Response.json(
      {
        error:
          "WorkBot couldn't turn that message into a request. Try again, or file it with the form.",
      } satisfies TriageFailed,
      { status: 502 },
    );
  }

  // The form's event, so the intake funnel counts both channels.
  await track("request_submitted", {
    requestId: created.id,
    team: created.team,
    priority: created.priority,
    channel: "api",
  });
  return Response.json(created satisfies PostResponse, { status: 201 });
}
