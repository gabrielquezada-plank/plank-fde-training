import { z } from "zod";

/**
 * POST /api/chat: the envelope useChat sends. The messages themselves are
 * checked by safeValidateUIMessages, which knows the shapes of the tool parts.
 */
/**
 * What the chat shows when no model of its route answers: the stream's error
 * says only this, while the trace keeps the provider's message.
 */
export const MODEL_UNREACHABLE =
  "WorkBot cannot reach its model right now. Try again in a minute.";

/** The longest text a person may send in one chat message. */
export const MAX_MESSAGE_LENGTH = 4_000;

export const PostRequest = z.object({
  id: z.string().min(1),
  messages: z.array(z.unknown()).min(1),
});
export type PostRequest = z.infer<typeof PostRequest>;

/** POST /api/chat answers 400 with the issues when the body is invalid. */
export const BadRequest = z.object({
  issues: z.array(
    z.object({
      code: z.string(),
      path: z.array(z.union([z.string(), z.number()])),
      message: z.string(),
    }),
  ),
});
export type BadRequest = z.infer<typeof BadRequest>;
