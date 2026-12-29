import type { UIMessage } from "ai";
import { z } from "zod";

/** The channels a message can come by, and how the page names each. */
export const CHANNEL_LABELS = { web: "Web", whatsapp: "WhatsApp" } as const;
export type Channel = keyof typeof CHANNEL_LABELS;

const Marked = z.object({ channel: z.enum(["web", "whatsapp"]) });

/** The message, marked with its channel. The mark never reaches the model. */
export const via = (channel: Channel, message: UIMessage): UIMessage => ({
  ...message,
  metadata: { channel } satisfies z.infer<typeof Marked>,
});

/** The channel a message came by; the web for one without a mark. */
export const channelOf = (message: UIMessage): Channel =>
  Marked.safeParse(message.metadata).data?.channel ?? "web";

/**
 * The browser's messages the server doesn't have: those after the last one
 * both hold. An older one missing from the server's copy was dropped there by
 * its size limit, so it is not new.
 */
export function unsaved(stored: UIMessage[], sent: UIMessage[]): UIMessage[] {
  const ids = new Set(stored.map(({ id }) => id));
  return sent.slice(sent.findLastIndex(({ id }) => ids.has(id)) + 1);
}
