"use client";

import { Trash2Icon } from "lucide-react";

import { ConfirmButton } from "@/components/confirm-button";
import { removeRequest } from "@/lib/request-actions";

/** The console's Delete button for one request, behind a confirmation. */
export function DeleteRequestButton({
  id,
  title,
}: {
  id: string;
  title: string;
}) {
  return (
    <ConfirmButton
      action={() => removeRequest(id)}
      title="Delete this request?"
      description={`"${title}" will be deleted for good, for everyone. This can't be undone.`}
      aria-label={`Delete ${title}`}
    >
      <Trash2Icon aria-hidden="true" />
      Delete
    </ConfirmButton>
  );
}
