"use client";

import { cn } from "cn";
import { type ReactNode, useActionState, useRef, useState } from "react";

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
  maxMb = Infinity,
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
  /** Refuses a larger file here, for one the host would drop on its way. */
  maxMb?: number;
  className?: string;
}) {
  const [state, formAction] = useActionState(action, {});
  const [tooLarge, setTooLarge] = useState<string>();
  const error = tooLarge ?? state.error;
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
          const files = [...(event.currentTarget.files ?? [])];
          const large = files.find((file) => file.size > maxMb * 1024 * 1024);
          setTooLarge(large && `${large.name} is over ${maxMb} MB.`);
          if (large) event.currentTarget.value = "";
          else if (files.length) event.currentTarget.form?.requestSubmit();
        }}
      />
      <PendingButton
        type="button"
        onClick={() => input.current?.click()}
        icon={icon}
        label={label}
        busyLabel={busyLabel}
      />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
