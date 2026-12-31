import { eventType } from "inngest";
import { z } from "zod";

/**
 * The workflow engine's events, each with a schema the SDK checks when one is
 * sent. Event data must be JSON, and stays small: ids, not documents.
 */

/** A document arrived in the inbox; starts its approval workflow. */
export const documentReceived = eventType("document/received", {
  schema: z.object({
    /** The inbox row's id. */
    id: z.uuid(),
    /** Who uploaded it, to tell them when it's filed. */
    uploader: z.string().min(1).max(200),
  }),
});

/**
 * A reviewer's answer for a document paused at review. The paused run waits
 * for this event with the same id.
 */
export const documentReviewed = eventType("document/reviewed", {
  schema: z.object({
    /** The inbox row's id, matched by the waiting run. */
    id: z.uuid(),
    decision: z.enum(["approve", "reject"]),
    /** Corrected values for the fields the reviewer changed, by field. */
    corrections: z.record(z.string(), z.unknown()).optional(),
  }),
});

/** A phone sent a message; starts the reply. */
export const messageReceived = eventType("channel/message-received", {
  schema: z.object({
    /** Twilio's id for the message, and its row's in inbound. */
    id: z.string().min(1),
    /** Our id for who sent it, to answer one message at a time. */
    sender: z.uuid(),
  }),
});

/** Who reads the domain events (src/lib/events.ts). */
export const CONSUMERS = ["notifications", "analytics"] as const;
export type Consumer = (typeof CONSUMERS)[number];

/** Deliver the domain events now, or give one consumer one event again. */
export const eventsRequested = eventType("events/requested", {
  schema: z.object({
    consumer: z.enum(CONSUMERS).optional(),
    /** The event's id in the events table. */
    id: z.string().regex(/^\d+$/).optional(),
  }),
});

/** Run the reminders now, as the morning schedule would. */
export const remindersRequested = eventType("reminders/requested", {
  schema: z.object({
    /** Who asked, for the log. */
    by: z.string().max(200).optional(),
  }),
});

/** Run the watch now, as the hourly schedule would. */
export const watchRequested = eventType("watch/requested", {
  schema: z.object({
    /** Who asked, for the log. */
    by: z.string().max(200).optional(),
  }),
});

/** Delete what has outlived its window now, as the nightly schedule would. */
export const retentionRequested = eventType("retention/requested", {
  schema: z.object({
    /** Who asked, for the log. */
    by: z.string().max(200).optional(),
  }),
});

/** Pull the tickets now, as the 15-minute schedule would. */
export const ticketsSyncRequested = eventType("tickets/sync-requested", {
  schema: z.object({
    /** Who asked, for the log. */
    by: z.string().max(200).optional(),
  }),
});

/** Reconcile the tickets now, as the nightly schedule would. */
export const ticketsReconcileRequested = eventType(
  "tickets/reconcile-requested",
  {
    schema: z.object({
      /** Who asked, for the log. */
      by: z.string().max(200).optional(),
    }),
  },
);
