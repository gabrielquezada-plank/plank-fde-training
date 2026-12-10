"use client";

import { useRef, useState, type ComponentProps } from "react";

import { Button } from "@/components/ui/button";

/**
 * A code block with a Copy button. It copies the pre's textContent, so the
 * clipboard gets the code, not the highlighting markup.
 */
export function CodeBlock({ children, ...props }: ComponentProps<"pre">) {
  const pre = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState(false);

  async function copy() {
    await navigator.clipboard.writeText(pre.current?.textContent ?? "");
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="group relative">
      <pre ref={pre} {...props}>
        {children}
      </pre>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={copy}
        className="absolute top-2 right-2 h-7 opacity-70 group-hover:opacity-100"
      >
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}
