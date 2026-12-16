"use client";

import { useState, useTransition } from "react";

import { AutoRefresh } from "@/app/admin/inbox/_components/auto-refresh";
import { Button } from "@/components/ui/button";
import { review } from "@/lib/inbox-actions";

type Decision = "approve" | "reject";

/**
 * Approve and Reject for a document waiting at review. Each sends the event
 * its paused run is waiting for. The run moves the row on a moment later,
 * so once the event is sent the buttons give way to a note and the page
 * refreshes until the row changes, which replaces this component.
 */
export function ReviewButtons({ id, name }: { id: string; name: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string>();
  const [sent, setSent] = useState<Decision>();
  const decide = (decision: Decision) =>
    startTransition(async () => {
      const result = await review(id, decision);
      setError(result.error);
      if (!result.error) setSent(decision);
    });

  if (sent) {
    return (
      <span role="status" className="text-sm text-muted-foreground">
        {sent === "approve" ? "Approving…" : "Rejecting…"}
        <AutoRefresh every={1500} />
      </span>
    );
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        disabled={pending}
        onClick={() => decide("approve")}
        aria-label={`Approve ${name}`}
      >
        Approve
      </Button>
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={() => decide("reject")}
        aria-label={`Reject ${name}`}
      >
        Reject
      </Button>
      {error && (
        <span role="alert" className="text-sm text-destructive">
          {error}
        </span>
      )}
    </span>
  );
}
