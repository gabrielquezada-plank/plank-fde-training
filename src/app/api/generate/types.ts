import { z } from "zod";

import { PageSpec } from "@/lib/generate";

/** POST /api/generate: a description of the page, and the page on screen for an edit. */
export const PostRequest = z.object({
  prompt: z.string().trim().min(1).max(2000),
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
