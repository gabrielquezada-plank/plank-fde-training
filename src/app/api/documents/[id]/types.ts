import { z } from "zod";

import { StoredDocument } from "@/lib/documents";
import { InboxItem } from "@/lib/inbox";
import { WorkRequest } from "@/lib/request-model";

/**
 * GET /api/documents/[id]: how a document's reading goes. It is over at
 * stored, rejected, expired or failed; until then a Retry-After header says
 * how many seconds to wait before asking again.
 */
export const GetResponse = InboxItem.pick({
  id: true,
  name: true,
  status: true,
  kind: true,
  error: true,
}).extend({
  /** The fields a reviewer is asked to check, while it waits for one. */
  review: z.array(z.string()),
  /** Once stored: the request it filed, unless it was deleted since. */
  request: WorkRequest.nullable(),
  /** Once stored: the record kept on that request. */
  document: StoredDocument.nullable(),
});
export type GetResponse = z.infer<typeof GetResponse>;

/** 404 for an id that isn't a document's. */
export const NotFound = z.object({ error: z.string() });
export type NotFound = z.infer<typeof NotFound>;
