"use client";

import { BellIcon } from "lucide-react";
import { useActionState } from "react";

import { PendingButton } from "@/components/pending-button";
import { runReminders } from "@/lib/inbox-actions";

/** Runs the morning reminders now, through the same function as the cron. */
export function RunRemindersButton() {
  const [state, action] = useActionState(runReminders, {});
  return (
    <form action={action} className="flex flex-col items-end gap-2">
      <PendingButton
        icon={<BellIcon aria-hidden />}
        label="Run the reminders now"
        busyLabel="Sending…"
      />
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
    </form>
  );
}
