import { z } from "zod";

/** POST /api/realtime: a caller's page names its call; the team names none. */
export const PostRequest = z.strictObject({ call: z.uuid().optional() });
export type PostRequest = z.infer<typeof PostRequest>;

/** 201: where to connect, and a pass that works once, within a minute. */
export const PostResponse = z.object({ url: z.url(), ticket: z.string() });
export type PostResponse = z.infer<typeof PostResponse>;
