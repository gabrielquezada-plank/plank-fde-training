import { z } from "zod";

import { PageSpec } from "@/lib/generate";

/** POST /api/generate: a description of the page, and the page on screen for an edit. */
/** The longest description a person may send to the page builder. */
export const MAX_PROMPT_LENGTH = 2_000;

export const PostRequest = z.object({
  prompt: z
    .string()
    .trim()
    .min(1)
    .max(
      MAX_PROMPT_LENGTH,
      `A description can be at most ${MAX_PROMPT_LENGTH.toLocaleString("en-US")} characters.`,
    ),
  currentSpec: PageSpec.optional(),
});
export type PostRequest = z.infer<typeof PostRequest>;

/** POST /api/generate answers 400 with the issues when the body is invalid. */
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

/** 502 when the company numbers the page is built from can't be read. */
export const GenerateFailed = z.object({ error: z.string() });
export type GenerateFailed = z.infer<typeof GenerateFailed>;
