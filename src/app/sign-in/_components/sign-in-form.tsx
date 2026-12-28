"use client";

import { useActionState } from "react";

import { PendingButton } from "@/components/pending-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signIn } from "@/lib/auth-actions";

/** Exchanges a key for a session, then goes to `next`. */
export function SignInForm({ next }: { next: string }) {
  const [state, action] = useActionState(signIn, {});
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="next" value={next} />
      <div className="flex flex-col gap-2">
        <Label htmlFor="key">Your key</Label>
        <Input
          id="key"
          name="key"
          type="password"
          autoComplete="current-password"
          placeholder="wb_…"
          required
          aria-describedby={state.error ? "key-error" : undefined}
          aria-invalid={state.error ? true : undefined}
        />
        {state.error && (
          <p id="key-error" role="alert" className="text-sm text-destructive">
            {state.error}
          </p>
        )}
      </div>
      <PendingButton
        label="Sign in"
        busyLabel="Signing in…"
        variant="default"
        size="default"
        className="self-start"
      />
    </form>
  );
}
