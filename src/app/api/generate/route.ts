import { createTextStreamResponse, streamText, toTextStream } from "ai";

import { PostRequest, type BadRequest } from "@/app/api/generate/types";
import { chatModel } from "@/lib/chat";
import { generateInstructions } from "@/lib/generate";
import { rateLimited } from "@/lib/rate-limit";
import { requestSummary } from "@/lib/requests";

// A page can take a while to write; the same limit as the chat route.
export const maxDuration = 60;

const badRequest = (issues: BadRequest["issues"]) =>
  Response.json({ issues } satisfies BadRequest, { status: 400 });

/** Streams the model's JSONL patches straight through, as plain text. */
export async function POST(request: Request) {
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

  const result = streamText({
    model: chatModel(),
    system: generateInstructions(await requestSummary(), body.data.currentSpec),
    prompt: body.data.prompt,
  });
  return createTextStreamResponse({
    stream: toTextStream({ stream: result.stream }),
  });
}
