"use client";

import { RefreshCwIcon } from "lucide-react";
import { useActionState } from "react";

import { PendingButton } from "@/components/pending-button";
import { syncNow } from "@/lib/ticket-actions";

/** Pulls the tickets now, through the same pull as the schedule. */
export function SyncButton() {
  const [state, action] = useActionState(syncNow, {});
  return (
    <form action={action} className="flex flex-col items-end gap-2">
      <PendingButton
        icon={<RefreshCwIcon aria-hidden />}
        label="Sync now"
        busyLabel="Syncing…"
      />
      {state.error ? (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      ) : (
        state.count !== undefined && (
          <p role="status" className="text-sm text-muted-foreground">
            {state.count === 1 ? "1 ticket" : `${state.count} tickets`} pulled.
          </p>
        )
      )}
    </form>
  );
}
