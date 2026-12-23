import { z } from "zod";

import { GitHubIssue } from "@/lib/unified";

/**
 * POST /api/webhooks/github: an issues delivery. The issue must read as
 * one (a list's names or a delivery's objects); it is kept raw for the copy.
 */
export const PostRequest = z.object({
  action: z.string(),
  issue: z.unknown().superRefine((value, ctx) => {
    const parsed = GitHubIssue.safeParse(value);
    if (parsed.success) return;
    for (const issue of parsed.error.issues) {
      ctx.addIssue({
        code: "custom",
        message: issue.message,
        path: issue.path,
      });
    }
  }),
  repository: z.object({ full_name: z.string() }),
});
export type PostRequest = z.infer<typeof PostRequest>;

/** POST: what the delivery did to the ticket. */
export const PostResponse = z.object({
  ticket: z.string(),
  outcome: z.enum(["stored", "older", "deleted"]),
});
export type PostResponse = z.infer<typeof PostResponse>;

/** 400 for a body that isn't JSON or isn't an issues delivery. */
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

/** 401, 503: why nothing was taken. */
export const Refused = z.object({ error: z.string() });
export type Refused = z.infer<typeof Refused>;
