"use client";

import { useUIStream } from "@json-render/react";
import { useState } from "react";

import { GeneratedUI } from "@/components/generated-ui";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

/** The curriculum's 3 scenarios, as WorkBot's. */
export const EXAMPLES = [
  "An operations dashboard: open requests by team and by priority, with the latest requests in a table",
  "A form to file an IT request, with a title, details, team and priority",
  "A timeline of the latest requests, newest first",
];

/** A prompt box, 3 examples, and the generated page drawn as it streams. */
export function Generator() {
  const [prompt, setPrompt] = useState("");
  const [sent, setSent] = useState(false);
  const { spec, isStreaming, error, send } = useUIStream({
    api: "/api/generate",
  });

  const generate = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || isStreaming) return;
    setPrompt(trimmed);
    setSent(true);
    void send(trimmed);
  };

  // A text stream carries no error events, so a reply with no root at all
  // is reported here rather than shown as a blank page.
  const empty = sent && !isStreaming && !error && !spec?.root;

  return (
    <div className="grid gap-8">
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          generate(prompt);
        }}
      >
        <Textarea
          aria-label="Describe the page"
          placeholder="Describe a dashboard, a form or a timeline"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              generate(prompt);
            }
          }}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={isStreaming || !prompt.trim()}>
            {isStreaming ? "Generating…" : "Generate"}
          </Button>
          {EXAMPLES.map((example) => (
            <Button
              key={example}
              type="button"
              variant="outline"
              size="sm"
              disabled={isStreaming}
              onClick={() => generate(example)}
            >
              {example.split(":")[0].split(",")[0]}
            </Button>
          ))}
        </div>
      </form>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          The page could not be generated: {error.message}
        </p>
      )}
      {empty && (
        <p role="status" className="text-sm text-muted-foreground">
          No page came back. Try describing it another way.
        </p>
      )}
      {spec?.root && <GeneratedUI spec={spec} loading={isStreaming} />}
    </div>
  );
}
