import { type Nodes, parseMarkdown } from "chat";

import type { Channel } from "@/lib/channel-model";
import { customer } from "@/lib/customer";

/*
 * How a reply reads on each channel: what the model is told, and what its
 * text is turned into whether or not it listened.
 */

/** A line for the model. The web's prompt was measured without one. */
export const CHANNEL_NOTES: Record<Exclude<Channel, "web">, string> = {
  sms: "Channel. Your reply is sent as a text message (SMS). Write plain text: no Markdown, no emoji, and a link as its bare address. Use under 300 characters when that is enough to answer.",
  whatsapp:
    "Channel. Your reply is sent as a WhatsApp message. Use bold at most: no headings, no tables, and a link as its bare address. Keep it under 1,000 characters.",
  slack:
    "Channel. Your reply is posted in Slack. Use short paragraphs, bold and lists: no headings and no tables. In a channel, each message starts with the name of who wrote it.",
};

/** For a phone nobody linked to a user: a stranger there is a customer. */
export const CUSTOMER_NOTE = `Who is writing. This person is a customer of ${customer.name}, not an employee. Answer from the documents, which are the ones customers may read. Never send them to an internal team or department, since they can't reach one: when they ask for a person, or need something you can't do even if they don't ask for one, call hand_off. Never promise a time, a call or a refund.`;

/** The most characters Twilio takes in one message, on SMS and WhatsApp. */
const MAX_BODY = 1600;
// Three dots: the single character would double what an SMS costs.
const CUT = "... (cut to fit)";

/** The text whole, or cut at a word with a note that it was. */
export function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  const room = text.slice(0, max - CUT.length + 1);
  return room.replace(/\s+\S*$/, "").slice(0, max - CUT.length) + CUT;
}

/** The marks a phone's app shows; SMS shows none, so it gets the words. */
const MARKS = {
  whatsapp: { strong: "*", emphasis: "_", delete: "~", code: "`" },
  sms: { strong: "", emphasis: "", delete: "", code: "" },
} as const;
type Marks = { [mark in keyof (typeof MARKS)["sms"]]: string };

const childrenOf = (node: Nodes): Nodes[] =>
  "children" in node ? node.children : [];

/** Text within a line. */
function inline(node: Nodes, marks: Marks): string {
  const inside = () =>
    childrenOf(node)
      .map((child) => inline(child, marks))
      .join("");
  switch (node.type) {
    case "strong":
    case "emphasis":
    case "delete":
      return `${marks[node.type]}${inside()}${marks[node.type]}`;
    case "inlineCode":
      return `${marks.code}${node.value}${marks.code}`;
    case "break":
      return "\n";
    case "image":
      return `${node.alt || "Image"} (${node.url})`;
    case "link": {
      // Marks around an address would become part of it.
      const label = childrenOf(node)
        .map((child) => inline(child, MARKS.sms))
        .join("");
      const bare = node.url.replace(/^mailto:/, "");
      return !label || bare.includes(label) ? bare : `${label} (${bare})`;
    }
    default:
      return "value" in node ? node.value : inside();
  }
}

/** A paragraph, a list, a table… as lines. */
function block(node: Nodes, marks: Marks): string {
  switch (node.type) {
    case "heading":
      // Marks don't nest, so a heading's own bold is dropped.
      return `${marks.strong}${inline({ ...node, type: "paragraph" }, MARKS.sms)}${marks.strong}`;
    case "code":
      return marks.code ? `\`\`\`${node.value}\`\`\`` : node.value;
    case "thematicBreak":
      return "";
    case "blockquote":
      return blocks(node, marks, "\n");
    case "list":
      return node.children
        .map((item, i) => {
          const mark = node.ordered ? `${(node.start ?? 1) + i}.` : "-";
          return `${mark} ${blocks(item, marks, "\n").replaceAll("\n", "\n  ")}`;
        })
        .join("\n");
    case "table": {
      const [head, ...rows] = node.children.map((row) =>
        row.children.map((cell) => inline(cell, MARKS.sms)),
      );
      return rows
        .map((row) => row.map((cell, i) => `${head[i]}: ${cell}`).join("; "))
        .join("\n");
    }
    default:
      return inline(node, marks);
  }
}

const blocks = (node: Nodes, marks: Marks, between: string): string =>
  childrenOf(node)
    .map((child) => block(child, marks))
    .filter(Boolean)
    .join(between);

const EMOJI = new RegExp("\\p{RGI_Emoji}", "gv");

/**
 * One character outside the basic alphabet makes every segment of an SMS hold
 * 70 characters instead of 160, so typographic marks become plain ones and
 * emoji go. An accent stays: a word matters more than a segment.
 */
const basic = (text: string): string =>
  text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u2022/g, "-")
    .replace(/[\u00a0\u202f]/g, " ")
    // A number in a box is a number.
    .replace(/([0-9#*])\ufe0f?\u20e3/g, "$1")
    .replace(EMOJI, "")
    .replace(/ {2,}(?=\S)/g, (spaces, at: number, whole: string) =>
      at === 0 || whole[at - 1] === "\n" ? spaces : " ",
    )
    .replace(/ +$/gm, "")
    .trim();

/** A reply as a phone shows it, within the length its channel takes. */
export function render(channel: "sms" | "whatsapp", text: string): string {
  const shown = blocks(parseMarkdown(text), MARKS[channel], "\n\n");
  const ready = channel === "sms" ? basic(shown) : shown;
  // A reply that is only an emoji or a line still has to say something.
  return cut(ready || text, MAX_BODY);
}
