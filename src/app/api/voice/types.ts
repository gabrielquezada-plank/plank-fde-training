import { z } from "zod";

// Only pure modules: the voice line, a Client Component, reads these too, so
// a team is any id here; the server picked it from the customer's teams.
import { MAX_LINE } from "@/lib/voice-model";

/** The most turns a call sends, and the longest turn. */
export const MAX_TURNS = 12;
export const MAX_TURN_LENGTH = 2_000;

/** POST /api/voice: the call so far, ending with what the caller said. */
export const PostRequest = z.object({
  /** The call's id, made up by its page, so that the team can follow it. */
  call: z.uuid().optional(),
  turns: z
    .array(
      z.object({
        role: z.enum(["caller", "workbot"]),
        text: z.string().trim().min(1).max(MAX_TURN_LENGTH),
      }),
    )
    .min(1)
    .max(MAX_TURNS)
    .refine((turns) => turns.at(-1)?.role === "caller", {
      message: "The last turn must be the caller's.",
    }),
});
export type PostRequest = z.infer<typeof PostRequest>;

/** 200 with WorkBot's next line, or 201 with the line that filed the request. */
export const PostResponse = z.object({
  say: z.string().max(MAX_LINE),
  request: z
    .object({ id: z.string(), title: z.string(), team: z.string() })
    .optional(),
});
export type PostResponse = z.infer<typeof PostResponse>;

/** 400 for an invalid body, with one issue per problem. */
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

/** 502 when the model's answer can't be used. */
export const VoiceFailed = z.object({ error: z.string() });
export type VoiceFailed = z.infer<typeof VoiceFailed>;
