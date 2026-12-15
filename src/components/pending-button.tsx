"use client";

import { LoaderCircle } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { useFormStatus } from "react-dom";

import { Button } from "@/components/ui/button";

/**
 * A button that shows its form is running: disabled, with a spinner and a
 * busy label, until the action returns. useFormStatus reports on the form the
 * button is rendered inside, so each form gets its own.
 */
export function PendingButton({
  icon,
  label,
  busyLabel,
  ...props
}: Omit<ComponentProps<typeof Button>, "children"> & {
  icon?: ReactNode;
  label: string;
  busyLabel: string;
}) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      variant="outline"
      size="sm"
      {...props}
      disabled={pending || props.disabled}
    >
      {pending ? <LoaderCircle className="animate-spin" aria-hidden /> : icon}
      {pending ? busyLabel : label}
    </Button>
  );
}
