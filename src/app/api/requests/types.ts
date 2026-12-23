import { z } from "zod";

import { RequestDraft, WorkRequest } from "@/lib/request-model";

/** GET /api/requests: every request, newest first. */
export const GetResponse = z.object({ requests: z.array(WorkRequest) });
export type GetResponse = z.infer<typeof GetResponse>;

/**
 * POST /api/requests: a request with any team, the shape a client composes.
 * The route parses it with the customer's RequestInput (requests.ts), the
 * schema the intake form validates with, which also checks the team.
 */
export const PostRequest = RequestDraft;
export type PostRequest = z.input<typeof PostRequest>;

/** POST /api/requests: the request as stored. */
export const PostResponse = WorkRequest;
export type PostResponse = z.infer<typeof PostResponse>;

/** 400 for an invalid body or one that is not JSON, with one issue per problem. */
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
