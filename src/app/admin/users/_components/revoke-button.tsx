"use client";

import { ConfirmButton } from "@/components/confirm-button";
import { endKey } from "@/lib/auth-actions";
import { revokeConnection } from "@/lib/credential-actions";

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

/** Deletes the token someone connected, behind a confirmation. */
export function RevokeConnectionButton({
  userId,
  name,
}: {
  userId: string;
  name: string;
}) {
  return (
    <ConfirmButton
      action={() => revokeConnection(userId)}
      title="Revoke this connection?"
      description={`WorkBot deletes the GitHub token ${name} connected, and files their tickets with its own from now on. The token still works elsewhere until ${name} deletes it on GitHub.`}
      confirmLabel="Revoke"
      variant="ghost"
      aria-label={`Revoke the GitHub connection of ${name}`}
    >
      Revoke
    </ConfirmButton>
  );
}
