"use client";

import { cn } from "cn";
import { type ReactNode, useActionState, useRef } from "react";

import { PendingButton } from "@/components/pending-button";

export type UploadState = { error?: string };

/**
 * A button that uploads a file, or several with multiple: it opens the file
 * picker, and choosing submits the form with requestSubmit(), so the pending state, the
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
  multiple = false,
  className,
}: {
  action: (state: UploadState, formData: FormData) => Promise<UploadState>;
  /** The form field the file is sent under. */
  name: string;
  accept: string;
  icon: ReactNode;
  label: string;
  busyLabel: string;
  /** Lets the picker choose several files, sent under the same name. */
  multiple?: boolean;
  className?: string;
}) {
  const [state, formAction] = useActionState(action, {});
  const input = useRef<HTMLInputElement>(null);
  return (
    <form
      action={formAction}
      className={cn("flex flex-col items-end gap-2", className)}
    >
      <input
        ref={input}
        type="file"
        name={name}
        accept={accept}
        multiple={multiple}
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
