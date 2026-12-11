import { z } from "zod";

import { WorkRequest } from "@/lib/request-model";

/** The shortest and longest message intake accepts. */
export const MIN_MESSAGE_LENGTH = 10;
export const MAX_MESSAGE_LENGTH = 10_000;

/** POST /api/intake: a message in plain words, such as an email's text. */
export const PostRequest = z.object({
  message: z
    .string()
    .trim()
    .min(
      MIN_MESSAGE_LENGTH,
      `A message needs at least ${MIN_MESSAGE_LENGTH} characters.`,
    )
    .max(
      MAX_MESSAGE_LENGTH,
      `A message can be at most ${MAX_MESSAGE_LENGTH.toLocaleString("en-US")} characters.`,
    ),
});
export type PostRequest = z.infer<typeof PostRequest>;

/** It answers 201 with the request it created. */
export const PostResponse = WorkRequest;
export type PostResponse = z.input<typeof PostResponse>;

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

/** 502 when the model's triage can't be made into a valid request. */
export const TriageFailed = z.object({ error: z.string() });
export type TriageFailed = z.infer<typeof TriageFailed>;
