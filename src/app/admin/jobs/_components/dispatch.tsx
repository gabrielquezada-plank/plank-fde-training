"use client";

import { useActionState } from "react";

import { PendingButton } from "@/components/pending-button";
import { dispatchEvents, type DispatchState } from "@/lib/event-actions";

export function Dispatch() {
  const [state, action] = useActionState<DispatchState>(
    () => dispatchEvents(),
    {},
  );
  return (
    <form action={action} className="flex items-center gap-3 text-sm">
      <PendingButton label="Dispatch now" busyLabel="Starting…" />
      {state.message && <p role="status">{state.message}</p>}
      {state.error && (
        <p role="alert" className="text-destructive">
          {state.error}
        </p>
      )}
    </form>
  );
}
