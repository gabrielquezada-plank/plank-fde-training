"use client";

import { useUIStream } from "@json-render/react";
import { useState } from "react";

import { MAX_PROMPT_LENGTH } from "@/app/api/generate/types";
import { GeneratedUI } from "@/components/generated-ui";
import type { TeamLook } from "@/components/request-badges";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

/** The curriculum's 3 scenarios, as WorkBot's. */
export const EXAMPLES = [
  "An operations dashboard: open requests by team and by priority, with the latest requests in a table",
  "A form to file an IT request, with a title, details, team and priority",
  "A timeline of the latest requests, newest first",
];

/** A prompt box, 3 examples, and the generated page drawn as it streams. */
export function Generator({ teams }: { teams: readonly TeamLook[] }) {
  const [prompt, setPrompt] = useState("");
  const [sent, setSent] = useState(false);
  // A new key per fresh page, so its state store starts empty.
  const [page, setPage] = useState(0);
  // Whether the last description was an edit of the page on screen.
  const [edited, setEdited] = useState(false);
  const { spec, isStreaming, error, send, clear, rawLines } = useUIStream({
    api: "/api/generate",
  });
  const editing = Boolean(spec?.root);

  // With a page on screen, a description is a follow-up: it goes with the
  // current spec, so the model edits the page instead of starting over.
  const generate = (text: string, fresh = !editing) => {
    const trimmed = text.trim();
    if (!trimmed || isStreaming) return;
    if (fresh) setPage((n) => n + 1);
    setPrompt(fresh ? trimmed : "");
    setSent(true);
    setEdited(!fresh);
    void send(trimmed, fresh ? undefined : { previousSpec: spec });
  };

  const startOver = () => {
    clear();
    setPrompt("");
    setSent(false);
    setEdited(false);
    setPage((n) => n + 1);
  };

  // A text stream carries no error events, so a reply with no root at all
  // is reported here rather than shown as a blank page.
  const empty = sent && !isStreaming && !error && !spec?.root;
  // An edit that came back with no patches left the page as it was: say so.
  const unchanged =
    edited &&
    !isStreaming &&
    !error &&
    Boolean(spec?.root) &&
    rawLines.length === 0;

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
          maxLength={MAX_PROMPT_LENGTH}
          aria-label={editing ? "Describe a change" : "Describe the page"}
          placeholder={
            editing
              ? "Describe a change, such as: make the chart a pie"
              : "Describe a dashboard, a form or a timeline"
          }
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
            {isStreaming ? "Generating…" : editing ? "Update page" : "Generate"}
          </Button>
          {editing && (
            <Button
              type="button"
              variant="ghost"
              disabled={isStreaming}
              onClick={startOver}
            >
              Start over
            </Button>
          )}
          {EXAMPLES.map((example) => (
            <Button
              key={example}
              type="button"
              variant="outline"
              size="sm"
              disabled={isStreaming}
              onClick={() => generate(example, true)}
            >
              {example.split(":")[0].split(",")[0]}
            </Button>
          ))}
        </div>
      </form>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error.message.includes("Too many requests")
            ? "You've reached this hour's limit of generated pages. Try again later."
            : `The page could not be generated: ${error.message}`}
        </p>
      )}
      {empty && (
        <p role="status" className="text-sm text-muted-foreground">
          No page came back. Try describing it another way.
        </p>
      )}
      {unchanged && (
        <p role="status" className="text-sm text-muted-foreground">
          Nothing on the page changed. Try naming what to change, such as
          &ldquo;make the team chart a pie&rdquo; or &ldquo;refresh the
          numbers&rdquo;.
        </p>
      )}
      {spec?.root && (
        <GeneratedUI
          key={page}
          spec={spec}
          loading={isStreaming}
          teams={teams}
        />
      )}
    </div>
  );
}
