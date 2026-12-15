"use client";

import { useActionState } from "react";

import { PendingButton } from "@/components/pending-button";
import { Input } from "@/components/ui/input";
import { askAboutRecording, type AskState } from "@/lib/request-actions";

/**
 * The question box under a recording's timeline. WorkBot answers from the
 * stored frame notes, and the last question and its answer show in place.
 */
export function RecordingQuestion({ recordingId }: { recordingId: string }) {
  const [state, action] = useActionState<AskState, FormData>(
    askAboutRecording.bind(null, recordingId),
    null,
  );
  return (
    <div className="flex flex-col gap-3">
      <form action={action} className="flex gap-2">
        <Input
          name="question"
          aria-label="Ask about this recording"
          placeholder="Ask about this recording"
          maxLength={500}
          required
        />
        <PendingButton variant="secondary" label="Ask" busyLabel="Asking…" />
      </form>
      {state && (
        <div className="text-sm">
          <p className="text-muted-foreground">{state.question}</p>
          {"answer" in state ? (
            <p className="mt-1 leading-relaxed">{state.answer}</p>
          ) : (
            <p role="alert" className="mt-1 text-destructive">
              {state.error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
