"use client";

import { useActionState, useState } from "react";

import { PendingButton } from "@/components/pending-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { addPromptVersion } from "@/lib/prompt-actions";

/** Adds a version, prefilled with the latest one's text; it starts with no traffic. */
export function NewVersionForm({
  latest,
  maxNote,
  maxText,
}: {
  latest: string;
  /** The longest note and prompt the server takes; a client can't import them. */
  maxNote: number;
  maxText: number;
}) {
  const [state, action] = useActionState(addPromptVersion, {});
  // Controlled, so an error keeps what was typed: React resets a form's
  // fields after each action. A saved version remounts the form (its key).
  const [note, setNote] = useState("");
  const [text, setText] = useState(latest);
  return (
    <form action={action} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="prompt-note">Note</Label>
        <Input
          id="prompt-note"
          name="note"
          required
          maxLength={maxNote}
          placeholder="what changed, in a few words"
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="prompt-text">Prompt</Label>
        <Textarea
          id="prompt-text"
          name="text"
          required
          maxLength={maxText}
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={12}
        />
      </div>
      <div className="flex items-center gap-3">
        <PendingButton
          label="Add the version"
          busyLabel="Adding…"
          variant="default"
        />
        <p className="text-sm text-muted-foreground">
          It starts with no traffic.
        </p>
      </div>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
    </form>
  );
}
