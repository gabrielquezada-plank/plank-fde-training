"use client";

import { Search } from "lucide-react";

import { PendingButton } from "@/components/pending-button";

/**
 * The Research section's submit button. It reads its form's pending state,
 * so it disables itself and shows a spinner while the investigation runs,
 * which can take minutes.
 */
export function InvestigateButton({ again }: { again: boolean }) {
  return (
    <PendingButton
      icon={<Search aria-hidden />}
      label={again ? "Investigate again" : "Investigate"}
      busyLabel="Investigating…"
    />
  );
}
