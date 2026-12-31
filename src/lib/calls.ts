import { createHash } from "node:crypto";

import { z } from "zod";

import { query } from "@/lib/db";
import { CUSTOMER } from "@/lib/env";
import { ServerFrame } from "@/lib/realtime-model";
import { logError } from "@/lib/redact";

/*
 * Live calls between processes: whoever has something to say publishes it
 * with NOTIFY, and every realtime server (src/lib/realtime.ts) listens.
 * NOTIFY keeps nothing: a frame sent while nobody listens is gone.
 */

/** This customer's channel. Any session of the database could listen to it. */
export const CHANNEL = `calls.${CUSTOMER}`;

/** A channel has no row-level security, so each frame names its tenant. */
export const Envelope = z.object({
  tenant: z.literal(CUSTOMER),
  frame: ServerFrame,
});

/** Postgres takes less than 8,000 bytes, the envelope included. */
const MAX_BYTES = 7_900;

/** The name the team sees for a call, which doesn't give its id away. */
export const callName = (id: string) =>
  createHash("sha256").update(id).digest("hex").slice(0, 8);

/** Tells every server. A frame that can't be sent never fails the call. */
export async function publish(frame: ServerFrame): Promise<void> {
  const seal = (sent: ServerFrame) =>
    JSON.stringify({ tenant: CUSTOMER, frame: sent });
  let payload = seal(frame);
  while (Buffer.byteLength(payload) > MAX_BYTES && "text" in frame) {
    const half = frame.text.slice(0, Math.floor(frame.text.length / 2));
    frame = { ...frame, text: half };
    payload = seal({ ...frame, text: `${half}…` });
  }
  try {
    await query("select pg_notify($1, $2)", [CHANNEL, payload]);
  } catch (error) {
    logError("Could not publish to the live calls", error);
  }
}
