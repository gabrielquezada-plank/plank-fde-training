import { createTextStreamResponse, streamText, toTextStream } from "ai";

import {
  PostRequest,
  type BadRequest,
  type GenerateFailed,
} from "@/app/api/generate/types";
import { logError } from "@/lib/redact";
import { customer } from "@/lib/customer";
import { generateInstructions } from "@/lib/generate";
import { rateLimited } from "@/lib/rate-limit";
import { requestSummary } from "@/lib/requests";
import { modelFor } from "@/lib/routing";
import { withTrace } from "@/lib/tracing";
import { authorized } from "@/lib/auth";

// A page can take a while to write; the same limit as the chat route.
export const maxDuration = 60;

const badRequest = (issues: BadRequest["issues"]) =>
  Response.json({ issues } satisfies BadRequest, { status: 400 });

/** Streams the model's JSONL patches straight through, as plain text. */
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

  let summary: Awaited<ReturnType<typeof requestSummary>>;
  try {
    summary = await requestSummary();
  } catch (error) {
    // Answered before the model call, so the page is never written from no numbers.
    console.error("generate: could not read the company numbers", error);
    return Response.json(
      {
        error: "WorkBot couldn't read the company numbers. Try again.",
      } satisfies GenerateFailed,
      { status: 502 },
    );
  }

  const system = generateInstructions(
    summary,
    customer.teams,
    body.data.currentSpec,
  );
  // The stream's calls start inside the trace and keep it to the end.
  const result = withTrace({ caller: "api", name: "generate" }, () =>
    streamText({
      // The default logs the error whole, with the request it carries.
      onError: ({ error }) => logError("generate:", error),
      model: modelFor("generate"),
      system,
      prompt: body.data.prompt,
    }),
  );
  return createTextStreamResponse({
    stream: toTextStream({ stream: result.stream }),
  });
}
