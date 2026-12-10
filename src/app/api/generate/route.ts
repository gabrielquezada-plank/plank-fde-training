import { createTextStreamResponse, streamText, toTextStream } from "ai";

import { PostRequest, type BadRequest } from "@/app/api/generate/types";
import { chatModel } from "@/lib/chat";
import { claudeCli } from "@/lib/claude-cli";
import { CHAT_MODEL, GENERATE_PROVIDER } from "@/lib/env";
import { generateInstructions } from "@/lib/generate";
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

  const system = generateInstructions(
    await requestSummary(),
    body.data.currentSpec,
  );
  const stream =
    GENERATE_PROVIDER === "claude-cli"
      ? cliStream(system, body.data.prompt)
      : toTextStream({
          stream: streamText({
            model: chatModel(),
            system,
            prompt: body.data.prompt,
          }).stream,
        });
  return createTextStreamResponse({ stream });
}

/**
 * The same page written through `claude -p` on the Claude Code subscription,
 * for local testing without API credits. An error ends the stream, which the
 * page reports as "No page came back" or a failed request.
 */
function cliStream(system: string, prompt: string): ReadableStream<string> {
  return new ReadableStream<string>({
    async start(controller) {
      try {
        await claudeCli().stream(
          {
            model: CHAT_MODEL || "claude-haiku-5-5",
            system,
            messages: [{ role: "user", content: prompt }],
          },
          { text: (delta) => controller.enqueue(delta), tool: () => {} },
        );
        controller.close();
      } catch (error) {
        controller.error(error);
      }
    },
  });
}
