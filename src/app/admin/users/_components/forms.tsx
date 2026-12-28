"use client";

import { useActionState } from "react";

import { PendingButton } from "@/components/pending-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { addKey, addUser, type UserState } from "@/lib/auth-actions";
import { ROLES, USER_KINDS } from "@/lib/roles";

/** What the action answered: an error, or the key, which shows only here. */
function Outcome({ state, name }: { state: UserState; name?: string }) {
  if (state.error) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {state.error}
      </p>
    );
  }
  if (!state.key) return null;
  return (
    <div role="status" className="rounded-lg border p-4 text-left text-sm">
      <p>The key of {name}. Copy it now: WorkBot can&apos;t show it again.</p>
      <code className="mt-2 block font-mono text-xs break-all whitespace-normal select-all">
        {state.key}
      </code>
    </div>
  );
}

/** Another key for someone, beside the ones they have. */
export function NewKeyButton({
  userId,
  name,
}: {
  userId: string;
  name: string;
}) {
  const [state, action] = useActionState(addKey.bind(null, userId), {});
  return (
    <form action={action} className="flex flex-col items-end gap-2">
      <PendingButton
        label="New key"
        busyLabel="Issuing…"
        aria-label={`New key for ${name}`}
      />
      <Outcome state={state} name={name} />
    </form>
  );
}

export function AddUserForm() {
  const [state, action] = useActionState(addUser, {});
  return (
    <form action={action} className="flex max-w-xl flex-col gap-4">
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex min-w-48 flex-1 flex-col gap-2">
          <Label htmlFor="name">Name</Label>
          <Input id="name" name="name" maxLength={80} required />
        </div>
        <Choice name="kind" label="Kind" options={USER_KINDS} />
        <Choice name="role" label="Role" options={ROLES} />
      </div>
      <PendingButton
        label="Add and issue a key"
        busyLabel="Adding…"
        variant="default"
        className="self-start"
      />
      <Outcome state={state} name={state.name} />
    </form>
  );
}

function Choice({
  name,
  label,
  options,
}: {
  name: string;
  label: string;
  options: readonly string[];
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={name}>{label}</Label>
      <NativeSelect id={name} name={name}>
        {options.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </NativeSelect>
    </div>
  );
}
