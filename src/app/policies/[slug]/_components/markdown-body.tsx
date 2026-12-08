import Link from "next/link";
import type { ReactNode } from "react";

import { type Block, type Inline, parseMarkdown } from "@/lib/markdown";

const HEADING_CLASS = {
  2: "mt-10 text-xl font-semibold tracking-tight",
  3: "mt-8 text-lg font-semibold",
  4: "mt-6 font-semibold",
} as const;

/** Renders trusted Markdown as React elements, styled to match the site. */
export function MarkdownBody({ source }: { source: string }) {
  return (
    <div className="max-w-prose leading-7">
      {parseMarkdown(source).map(renderBlock)}
    </div>
  );
}

function renderBlock(block: Block, key: number): ReactNode {
  switch (block.type) {
    case "heading": {
      const Tag = `h${block.level}` as const;
      return (
        <Tag key={key} className={HEADING_CLASS[block.level]}>
          {block.children.map(renderInline)}
        </Tag>
      );
    }
    case "paragraph":
      return (
        <p key={key} className="mt-4">
          {block.children.map(renderInline)}
        </p>
      );
    case "list": {
      const Tag = block.ordered ? "ol" : "ul";
      return (
        <Tag
          key={key}
          className={`mt-4 space-y-2 pl-6 ${block.ordered ? "list-decimal" : "list-disc"}`}
        >
          {block.items.map((item, i) => (
            <li key={i}>{item.map(renderInline)}</li>
          ))}
        </Tag>
      );
    }
  }
}

function renderInline(node: Inline, key: number): ReactNode {
  switch (node.type) {
    case "text":
      return node.text;
    case "strong":
      return (
        <strong key={key} className="font-semibold">
          {node.children.map(renderInline)}
        </strong>
      );
    case "em":
      return <em key={key}>{node.children.map(renderInline)}</em>;
    case "code":
      return (
        <code
          key={key}
          className="rounded bg-muted px-1 py-0.5 font-mono text-sm"
        >
          {node.text}
        </code>
      );
    case "link":
      return (
        <Link
          key={key}
          href={node.href}
          className="font-medium underline underline-offset-4"
        >
          {node.children.map(renderInline)}
        </Link>
      );
  }
}
