"use client";

import { LoaderCircle } from "lucide-react";
import { useState, useTransition } from "react";

import { AutoRefresh } from "@/app/admin/inbox/_components/auto-refresh";
import { Button } from "@/components/ui/button";
import { review } from "@/lib/inbox-actions";

type Decision = "approve" | "reject";

const BUSY: Record<Decision, string> = {
  approve: "Approving…",
  reject: "Rejecting…",
};

/**
 * Approve and Reject for a document waiting at review. Each sends the event
 * its paused run is waiting for, and the run moves the row on a moment
 * later. From the click until the row changes (which replaces this
 * component), both buttons stay disabled and the clicked one spins, so a
 * decision can't be sent twice; once the event is sent, the page refreshes
 * until the run has moved the row.
 */
export function ReviewButtons({ id, name }: { id: string; name: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string>();
  const [chosen, setChosen] = useState<Decision>();
  const [sent, setSent] = useState(false);
  const busy = pending || sent;

  const decide = (decision: Decision) => {
    setChosen(decision);
    startTransition(async () => {
      const result = await review(id, decision);
      setError(result.error);
      setSent(!result.error);
    });
  };

  const button = (decision: Decision, label: string) => {
    const spinning = busy && chosen === decision;
    return (
      <Button
        size="sm"
        variant={decision === "approve" ? "default" : "outline"}
        disabled={busy}
        onClick={() => decide(decision)}
        aria-label={`${label} ${name}`}
      >
        {spinning && <LoaderCircle className="animate-spin" aria-hidden />}
        {spinning ? BUSY[decision] : label}
      </Button>
    );
  };

  return (
    <span
      className="inline-flex flex-wrap items-center gap-2"
      aria-busy={busy || undefined}
    >
      {button("approve", "Approve")}
      {button("reject", "Reject")}
      {sent && <AutoRefresh every={1500} />}
      {error && (
        <span role="alert" className="text-sm text-destructive">
          {error}
        </span>
      )}
    </span>
  );
}
