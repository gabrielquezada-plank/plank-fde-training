"use client";

import { TriangleAlertIcon } from "lucide-react";
import { useState, useTransition, type ReactNode } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

/**
 * A red button for an action that deletes something. It opens a dialog that
 * says what will happen, and runs the action only when the person confirms.
 * The action can be a Server Function, which runs in a transition, so the
 * dialog shows that it's working and closes when it's done.
 */
export function ConfirmButton({
  action,
  title,
  description,
  confirmLabel = "Delete",
  children,
  size = "sm",
  variant = "destructive",
  className,
  "aria-label": ariaLabel,
}: {
  action: () => void | Promise<void>;
  title: string;
  description: string;
  confirmLabel?: string;
  children: ReactNode;
  size?: "sm" | "default" | "icon-sm" | "icon";
  variant?: "destructive" | "ghost";
  className?: string;
  "aria-label"?: string;
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  const confirm = () =>
    startTransition(async () => {
      await action();
      setOpen(false);
    });

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger
        render={
          <Button
            type="button"
            variant={variant}
            size={size}
            aria-label={ariaLabel}
            className={className}
          />
        }
      >
        {children}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogMedia className="bg-destructive/10 text-destructive">
            <TriangleAlertIcon />
          </AlertDialogMedia>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={confirm}
            disabled={pending}
            className="bg-destructive text-white hover:bg-destructive/90"
          >
            {pending ? "Deleting…" : confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
