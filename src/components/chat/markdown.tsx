import ReactMarkdown from "react-markdown";
import rehypeHighlight from "rehype-highlight";

import { CodeBlock } from "@/components/chat/code-block";

/**
 * Renders a reply's Markdown, with highlighted code blocks you can copy. An
 * image shows as its description and never loads: a browser fetches an image
 * by itself, so a planted instruction could have the model write one whose
 * address carries the conversation to another site.
 */
export function Markdown({ children }: { children: string }) {
  return (
    <div className="prose prose-sm prose-neutral max-w-none dark:prose-invert prose-pre:bg-muted prose-pre:text-foreground">
      <ReactMarkdown
        rehypePlugins={[rehypeHighlight]}
        components={{
          // react-markdown passes its syntax-tree node too; the pre gets the rest.
          pre: (props) => {
            const rest = { ...props };
            delete rest.node;
            return <CodeBlock {...rest} />;
          },
          img: ({ alt }) => <span>[Image: {alt || "no description"}]</span>,
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
