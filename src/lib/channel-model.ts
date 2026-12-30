import type { UIMessage } from "ai";
import { z } from "zod";

import type { User } from "@/lib/roles";

/** The channels a message can come by, and how the page names each. */
export const CHANNEL_LABELS = {
  web: "Web",
  whatsapp: "WhatsApp",
  sms: "SMS",
  slack: "Slack",
} as const;
export type Channel = keyof typeof CHANNEL_LABELS;

const Marked = z.object({
  channel: z.enum(["web", "whatsapp", "sms", "slack"]),
});

/** The message, marked with its channel. The mark never reaches the model. */
export const via = (channel: Channel, message: UIMessage): UIMessage => ({
  ...message,
  metadata: { channel } satisfies z.infer<typeof Marked>,
});

/** The channel a message came by; the web for one without a mark. */
export const channelOf = (message: UIMessage): Channel =>
  Marked.safeParse(message.metadata).data?.channel ?? "web";

/** Where a message came from: a phone's number, as +15105550142, or a Slack id. */
export type Address = { channel: Exclude<Channel, "web">; address: string };

/**
 * Who a person is, for an admin's page: a user's name, the end of a phone's
 * number, a Slack thread, or a browser nobody signed in on.
 */
export function whoIs(person: string, name: string | null): string {
  if (name) return name;
  if (person.startsWith("slack:")) return "Slack";
  const phone = /^(whatsapp|sms):\+\d+(\d{4})$/.exec(person);
  if (phone) return `${CHANNEL_LABELS[phone[1] as Channel]} …${phone[2]}`;
  return person.startsWith("user:") ? "A removed user" : "A web visitor";
}

/** Who sent it, and the conversation it continues. */
export type Sender = {
  /** Our id for the address, which says nothing about it. */
  id: string;
  person: string;
  conversation: string;
  /** Asked not to be written to. */
  optedOut: boolean;
  /** The WorkBot user behind it, whose role sets the tools. */
  user?: User;
};

/** How long a code that links a channel is valid. */
export const LINK_MINUTES = 10;

/** What asking for a code gives. */
export type CodeState = { code: string } | { error: string };

/** WorkBot's own numbers, from the customer's file, as +15105550142. */
export type Numbers = { whatsapp?: string; sms?: string };

/** Links that open an app with the message typed in, one for each number. */
export function phoneLinks(numbers: Numbers, text: string) {
  const typed = encodeURIComponent(text);
  return [
    ...(numbers.whatsapp
      ? [
          {
            label: "Open WhatsApp",
            href: `https://wa.me/${numbers.whatsapp.slice(1)}?text=${typed}`,
          },
        ]
      : []),
    // iPhone reads the text after "&", and Android after "?": both take "?&".
    ...(numbers.sms
      ? [
          {
            label: "Open the SMS app",
            href: `sms:${numbers.sms}?&body=${typed}`,
          },
        ]
      : []),
  ];
}

/**
 * The browser's messages the server doesn't have: those after the last one
 * both hold. An older one missing from the server's copy was dropped there by
 * its size limit, so it is not new.
 */
export function unsaved(stored: UIMessage[], sent: UIMessage[]): UIMessage[] {
  const ids = new Set(stored.map(({ id }) => id));
  return sent.slice(sent.findLastIndex(({ id }) => ids.has(id)) + 1);
}
