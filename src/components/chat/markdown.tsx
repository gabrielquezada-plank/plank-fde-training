import ReactMarkdown from "react-markdown";
import rehypeHighlight from "rehype-highlight";

import { CodeBlock } from "@/components/chat/code-block";

/** Renders a reply's Markdown, with highlighted code blocks you can copy. */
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
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
