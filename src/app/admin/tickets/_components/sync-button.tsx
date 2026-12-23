"use client";

import { ListChecksIcon, RefreshCwIcon } from "lucide-react";
import { useActionState } from "react";

import { PendingButton } from "@/components/pending-button";
import { reconcileNow, syncNow, type SyncState } from "@/lib/ticket-actions";

/** What a pull did, in a sentence. */
function said(state: SyncState): string | null {
  if (state.count === undefined) return null;
  const pulled = state.count === 1 ? "1 ticket" : `${state.count} tickets`;
  return state.missed === undefined
    ? `${pulled} pulled.`
    : `${pulled} read: ${state.missed} missed, ${state.gone} gone.`;
}

/** Pulls the tickets now, through the same pull as the schedule. */
export function SyncButton() {
  return (
    <Run
      action={syncNow}
      label="Sync now"
      busy="Syncing…"
      icon={<RefreshCwIcon aria-hidden />}
    />
  );
}

/** Reads every issue now, as the nightly reconciliation does. */
export function ReconcileButton() {
  return (
    <Run
      action={reconcileNow}
      label="Reconcile now"
      busy="Reconciling…"
      icon={<ListChecksIcon aria-hidden />}
    />
  );
}

function Run({
  action: run,
  label,
  busy,
  icon,
}: {
  action: () => Promise<SyncState>;
  label: string;
  busy: string;
  icon: React.ReactNode;
}) {
  const [state, action] = useActionState(run, {});
  return (
    <form action={action} className="flex flex-col items-end gap-2">
      <PendingButton icon={icon} label={label} busyLabel={busy} />
      {state.error ? (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      ) : (
        said(state) && (
          <p role="status" className="text-sm text-muted-foreground">
            {said(state)}
          </p>
        )
      )}
    </form>
  );
}
