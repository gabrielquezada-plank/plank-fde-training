"use client";

import { useActionState } from "react";

import { PendingButton } from "@/components/pending-button";
import { sendLetterBack, type SendBackState } from "@/lib/dead-letter-actions";

/** Runs a letter's work again, and says why when it can't. */
export function SendBack({ id, label }: { id: string; label: string }) {
  const [state, action] = useActionState<SendBackState>(
    () => sendLetterBack(id),
    {},
  );
  return (
    <form action={action} className="grid justify-items-end gap-1">
      <PendingButton
        label="Send back"
        busyLabel="Sending…"
        aria-label={`Send back ${label}`}
      />
      {state.error && (
        <p role="alert" className="text-destructive">
          {state.error}
        </p>
      )}
    </form>
  );
}
