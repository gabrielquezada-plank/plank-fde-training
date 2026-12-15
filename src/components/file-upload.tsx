"use client";

import { type ReactNode, useActionState, useRef } from "react";

import { PendingButton } from "@/components/pending-button";

export type UploadState = { error?: string };

/**
 * A button that uploads one file: it opens the file picker, and choosing a
 * file submits the form with requestSubmit(), so the pending state, the
 * refresh and a redirect work as for any form. The button shows busyLabel
 * while the action runs, and the action's error shows under it.
 */
export function FileUpload({
  action,
  name,
  accept,
  icon,
  label,
  busyLabel,
}: {
  action: (state: UploadState, formData: FormData) => Promise<UploadState>;
  /** The form field the file is sent under. */
  name: string;
  accept: string;
  icon: ReactNode;
  label: string;
  busyLabel: string;
}) {
  const [state, formAction] = useActionState(action, {});
  const input = useRef<HTMLInputElement>(null);
  return (
    <form action={formAction} className="flex flex-col items-end gap-2">
      <input
        ref={input}
        type="file"
        name={name}
        accept={accept}
        hidden
        onChange={(event) => {
          if (event.currentTarget.files?.length) {
            event.currentTarget.form?.requestSubmit();
          }
        }}
      />
      <PendingButton
        type="button"
        onClick={() => input.current?.click()}
        icon={icon}
        label={label}
        busyLabel={busyLabel}
      />
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
    </form>
  );
}
