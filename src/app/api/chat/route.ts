import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  safeValidateUIMessages,
  streamText,
  toUIMessageStream,
} from "ai";

import { PostRequest, type BadRequest } from "@/app/api/chat/types";
import { MAX_ROUNDS } from "@/lib/providers";
import { chatModel, chatTools } from "@/lib/chat";
import { SYSTEM_PROMPT } from "@/lib/system-prompt";

// A tool loop on the large model can outlast the platform's default limit;
// this raises it for this route, up to the plan's ceiling. The route runs on
// the Node.js runtime, the default, which the SDKs and the database need.
export const maxDuration = 60;

const badRequest = (issues: BadRequest["issues"]) =>
  Response.json({ issues } satisfies BadRequest, { status: 400 });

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

  const envelope = PostRequest.safeParse(input);
  if (!envelope.success) {
    return badRequest(
      envelope.error.issues.map(({ code, path, message }) => ({
        code,
        path: path.map((p) => (typeof p === "symbol" ? String(p) : p)),
        message,
      })),
    );
  }

  const messages = await safeValidateUIMessages({
    messages: envelope.data.messages,
    tools: chatTools,
  });
  if (!messages.success) {
    return badRequest([
      {
        code: "invalid_messages",
        path: ["messages"],
        message: messages.error.message,
      },
    ]);
  }

  const result = streamText({
    model: chatModel(),
    system: SYSTEM_PROMPT,
    messages: await convertToModelMessages(messages.data),
    tools: chatTools,
    // The same 8 rounds as the terminal's tool loop.
    stopWhen: isStepCount(MAX_ROUNDS),
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream, tools: chatTools }),
  });
}
