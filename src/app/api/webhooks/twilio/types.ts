import { z } from "zod";

/** Twilio's id of a message: SMS or MMS, then 32 hexadecimal digits. */
const MessageSid = z.string().regex(/^(SM|MM)[0-9a-f]{32}$/i);

/** POST /api/webhooks/twilio: a message someone sent. */
export const PostRequest = z.object({
  MessageSid,
  From: z.string().min(1),
  /** Empty for a photo or a voice note. */
  Body: z.string().default(""),
});

/** POST /api/webhooks/twilio/status?id=…: a report on one WorkBot sent. */
export const StatusRequest = z.object({
  id: z.uuid(),
  MessageSid,
  MessageStatus: z.string().min(1),
  ErrorCode: z.string().regex(/^\d*$/).optional(),
});
