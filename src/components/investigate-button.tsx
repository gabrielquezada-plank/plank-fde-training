"use client";

import { LoaderCircle, Search } from "lucide-react";
import { useFormStatus } from "react-dom";

import { Button } from "@/components/ui/button";

/**
 * The Research section's submit button. It reads its form's pending state,
 * so it disables itself and shows a spinner while the investigation runs,
 * which can take minutes.
 */
export function InvestigateButton({ again }: { again: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="outline" size="sm" disabled={pending}>
      {pending ? (
        <LoaderCircle className="animate-spin" aria-hidden />
      ) : (
        <Search aria-hidden />
      )}
      {pending ? "Investigating…" : again ? "Investigate again" : "Investigate"}
    </Button>
  );
}
