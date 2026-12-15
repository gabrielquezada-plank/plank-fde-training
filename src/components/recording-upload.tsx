"use client";

import { Film } from "lucide-react";
import { useActionState, useRef } from "react";

import { PendingButton } from "@/components/pending-button";
import { attachRecording, type AttachState } from "@/lib/request-actions";

/**
 * Attach a recording: the button opens the file picker, and choosing a file
 * submits the form with requestSubmit(), so the pending state and the refresh
 * work as for any form. The button shows "Reading the recording…" until the
 * timeline is filed, and a failure shows under it.
 */
export function RecordingUpload({ requestId }: { requestId: string }) {
  const [state, action] = useActionState<AttachState, FormData>(
    attachRecording.bind(null, requestId),
    {},
  );
  const input = useRef<HTMLInputElement>(null);
  return (
    <form action={action} className="flex flex-col items-end gap-2">
      <input
        ref={input}
        type="file"
        name="file"
        accept="video/*"
        hidden
        onChange={(event) => {
          if (event.currentTarget.files?.length) {
            event.currentTarget.form?.requestSubmit();
          }
        }}
      />
      <PendingButton
        type="button"
        onClick={() => input.current?.click()}
        icon={<Film aria-hidden />}
        label="Attach a recording"
        busyLabel="Reading the recording…"
      />
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
    </form>
  );
}
