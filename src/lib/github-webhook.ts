import { createHmac, timingSafeEqual } from "node:crypto";

import { query } from "@/lib/db";
import { lagSince, logSync } from "@/lib/freshness";
import {
  fromIssue,
  fromLogin,
  issueLogins,
  upsertContact,
  upsertTicket,
} from "@/lib/unified";

/**
 * GitHub's issues webhook, between pulls. A delivery is signed with the
 * shared secret; one that checks out replaces its ticket through the same
 * mapping as the pull, or drops it when the issue was deleted. The upsert's
 * version check makes a redelivery harmless and drops one out of order.
 */

/**
 * Whether the X-Hub-Signature-256 header is the body's HMAC-SHA256 under
 * the secret, compared in constant time.
 */
export function signedBy(
  body: string,
  header: string | null,
  secret: string,
): boolean {
  if (!header) return false;
  const expected = Buffer.from(
    `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`,
  );
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** What a delivery did to the copy. */
export type Received = {
  ticket: string;
  outcome: "stored" | "older" | "deleted";
};

/**
 * Applies one issues delivery of the repository: a deleted issue loses its
 * row, any other action replaces it unless the copy holds a newer version.
 * Each delivery logs its lag; a deletion has none to log.
 */
export async function receiveIssue(
  action: string,
  issue: unknown,
  repository: string,
): Promise<Received> {
  const ticket = fromIssue(issue, repository);
  if (action === "deleted") {
    await query("delete from tickets where id = $1", [ticket.id]);
    await logSync("webhook", ticket.id);
    return { ticket: ticket.id, outcome: "deleted" };
  }
  const stored = await upsertTicket(ticket);
  for (const login of issueLogins(issue)) {
    await upsertContact(fromLogin(login));
  }
  await logSync("webhook", ticket.id, lagSince(ticket.updatedAt));
  return { ticket: ticket.id, outcome: stored ? "stored" : "older" };
}
