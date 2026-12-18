import { z } from "zod";

import { RequestInput, WorkRequest } from "@/lib/request-model";

/** GET /api/requests: every request, newest first. */
export const GetResponse = z.object({ requests: z.array(WorkRequest) });
export type GetResponse = z.infer<typeof GetResponse>;

/** POST /api/requests: the same schema the intake form validates with. */
export const PostRequest = RequestInput;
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
