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
