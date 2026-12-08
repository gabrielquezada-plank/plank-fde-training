/**
 * A small Markdown parser for content WorkBot writes itself, such as the
 * policies. It handles headings, paragraphs, lists, bold, italic, inline code
 * and links, and returns a tree that a component renders as React elements,
 * so no HTML string ever reaches the page.
 */

export type Inline =
  | { type: "text"; text: string }
  | { type: "strong"; children: Inline[] }
  | { type: "em"; children: Inline[] }
  | { type: "code"; text: string }
  | { type: "link"; href: string; children: Inline[] };

export type Block =
  | { type: "heading"; level: 2 | 3 | 4; children: Inline[] }
  | { type: "paragraph"; children: Inline[] }
  | { type: "list"; ordered: boolean; items: Inline[][] };

const HEADING = /^(#{2,4})\s+(.*)$/;
const BULLET = /^[-*]\s+(.*)$/;
const NUMBERED = /^\d+\.\s+(.*)$/;

/** Splits Markdown into blocks. A `#` heading is left to the page title. */
export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | undefined;

  const flush = () => {
    if (paragraph.length > 0) {
      blocks.push({
        type: "paragraph",
        children: parseInline(paragraph.join(" ")),
      });
      paragraph = [];
    }
    if (list) {
      blocks.push({
        type: "list",
        ordered: list.ordered,
        items: list.items.map(parseInline),
      });
      list = undefined;
    }
  };

  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "") {
      flush();
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      blocks.push({
        type: "heading",
        level: heading[1].length as 2 | 3 | 4,
        children: parseInline(heading[2]),
      });
      continue;
    }

    const bullet = BULLET.exec(line);
    const numbered = NUMBERED.exec(line);
    const item = bullet ?? numbered;
    if (item) {
      const ordered = numbered !== null;
      if (paragraph.length > 0 || (list && list.ordered !== ordered)) flush();
      list ??= { ordered, items: [] };
      list.items.push(item[1]);
      continue;
    }

    if (list) {
      // An indented line continues the list item above it.
      if (raw.startsWith(" ")) {
        list.items[list.items.length - 1] += ` ${line}`;
        continue;
      }
      flush();
    }
    paragraph.push(line);
  }
  flush();
  return blocks;
}

// Order matters: code first, so `**` inside backticks stays literal.
const INLINE =
  /`([^`]+)`|\*\*(.+?)\*\*|\*(.+?)\*|_(.+?)_|\[([^\]]+)\]\(([^)\s]+)\)/;

/** Splits a line of text into plain text, emphasis, code and links. */
export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let rest = text;

  while (rest.length > 0) {
    const match = INLINE.exec(rest);
    if (!match) {
      out.push({ type: "text", text: rest });
      break;
    }
    if (match.index > 0) {
      out.push({ type: "text", text: rest.slice(0, match.index) });
    }

    const [whole, code, strong, star, underscore, label, href] = match;
    if (code !== undefined) out.push({ type: "code", text: code });
    else if (strong !== undefined)
      out.push({ type: "strong", children: parseInline(strong) });
    else if (star !== undefined || underscore !== undefined)
      out.push({ type: "em", children: parseInline(star ?? underscore) });
    else if (isSafeHref(href))
      out.push({ type: "link", href, children: parseInline(label) });
    else out.push(...parseInline(label));

    rest = rest.slice(match.index + whole.length);
  }
  return out;
}

/** Links may point inside WorkBot, to https or to an email address. */
function isSafeHref(href: string): boolean {
  return /^(\/(?!\/)|#|https:\/\/|mailto:)/.test(href);
}
