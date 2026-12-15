import { z } from "zod";

import { StoredDocument } from "@/lib/documents";
import { WorkRequest } from "@/lib/request-model";

/** The longest text a JSON body may carry; the engine reads 20,000 of it. */
export const MAX_TEXT_BODY = 100_000;

/**
 * POST /api/documents as JSON: a document's text, or a public http(s) page.
 * A file is sent as multipart form data under "document" instead.
 */
export const DocumentBody = z.union([
  z.object({ text: z.string().trim().min(1).max(MAX_TEXT_BODY) }).strict(),
  // The route also refuses hosts that resolve to private addresses.
  z.object({ url: z.url({ protocol: /^https?$/ }) }).strict(),
]);
export type DocumentBody = z.infer<typeof DocumentBody>;

/** 201: the request the document filed, and the record kept on it. */
export const PostResponse = z.object({
  request: WorkRequest,
  document: StoredDocument,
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

/** 502 when the document couldn't be read. */
export const DocumentFailed = z.object({ error: z.string() });
export type DocumentFailed = z.infer<typeof DocumentFailed>;
