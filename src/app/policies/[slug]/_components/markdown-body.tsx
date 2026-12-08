import Markdown from "react-markdown";

/** Renders a policy's Markdown body, styled by the typography plugin. */
export function MarkdownBody({ source }: { source: string }) {
  return (
    <div className="prose prose-neutral mt-10 dark:prose-invert">
      <Markdown>{source}</Markdown>
    </div>
  );
}
