"use client";

import { ConfirmButton } from "@/components/confirm-button";
import { endKey } from "@/lib/auth-actions";

/** Ends a key, behind a confirmation: its sessions end with it. */
export function RevokeButton({
  id,
  name,
  last4,
}: {
  id: string;
  name: string;
  last4: string;
}) {
  return (
    <ConfirmButton
      action={() => endKey(id)}
      title="Revoke this key?"
      description={`The key of ${name} ending in ${last4} stops working now, and every browser signed in with it is signed out. This can't be undone.`}
      confirmLabel="Revoke"
      variant="ghost"
      aria-label={`Revoke the key of ${name} ending in ${last4}`}
    >
      Revoke
    </ConfirmButton>
  );
}
