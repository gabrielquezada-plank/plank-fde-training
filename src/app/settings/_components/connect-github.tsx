"use client";

import { useActionState } from "react";

import { ConfirmButton } from "@/components/confirm-button";
import { PendingButton } from "@/components/pending-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { connectGitHub, disconnectGitHub } from "@/lib/credential-actions";

/** Takes a token in. It never comes back: the page shows only since when. */
export function ConnectGitHubForm({
  repository,
  connected,
}: {
  repository: string;
  connected: boolean;
}) {
  const [state, action] = useActionState(connectGitHub, {});
  return (
    <form action={action} className="grid gap-2">
      <Label htmlFor="token">
        {connected ? "Replace the token" : "Personal access token"}
      </Label>
      <div className="flex flex-wrap gap-2">
        <Input
          id="token"
          name="token"
          type="password"
          autoComplete="off"
          required
          aria-describedby="token-help"
          className="min-w-48 flex-1"
        />
        <PendingButton
          label={connected ? "Replace" : "Connect"}
          busyLabel="Saving…"
          variant="default"
          size="default"
        />
      </div>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      <p id="token-help" className="text-sm text-muted-foreground">
        A fine-grained token for {repository} only, with Issues read and write.
        WorkBot stores it encrypted, and first uses it when it files something
        for you.
      </p>
    </form>
  );
}

export function DisconnectGitHubButton() {
  return (
    <ConfirmButton
      action={disconnectGitHub}
      title="Disconnect GitHub?"
      description="WorkBot deletes its copy of your token. The token still works elsewhere until you delete it on GitHub."
      confirmLabel="Disconnect"
    >
      Disconnect
    </ConfirmButton>
  );
}
