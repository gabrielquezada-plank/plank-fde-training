"use server";

import { refresh } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";

import {
  createRequest,
  RequestInput,
  RequestStatus,
  setRequestStatus,
} from "@/lib/requests";

type Field = "title" | "details" | "team" | "priority";

export type SubmitRequestState = {
  errors?: Partial<Record<Field, string[]>>;
  values?: Record<Field, string>;
};

/**
 * The intake form's Server Action. Invalid input comes back as one message per
 * field, with what was typed, so the form can show both. Valid input is stored
 * and redirect() throws, so nothing after it runs.
 */
export async function submitRequest(
  _state: SubmitRequestState,
  formData: FormData,
): Promise<SubmitRequestState> {
  const read = (name: Field) => {
    const value = formData.get(name);
    return typeof value === "string" ? value : "";
  };
  const values = {
    title: read("title"),
    details: read("details"),
    team: read("team"),
    priority: read("priority"),
  };

  const parsed = RequestInput.safeParse(values);
  if (!parsed.success) {
    return { errors: z.flattenError(parsed.error).fieldErrors, values };
  }

  await createRequest(parsed.data);
  redirect("/requests");
}

/**
 * The status buttons' Server Action. The detail page binds the request id and
 * the clicked button sends its status. Anyone can POST to an action, so both
 * are checked here: an invalid status throws before anything changes, and an
 * unknown id answers with a 404. refresh() re-renders the page in the same
 * response, so it shows the new badge and buttons.
 */
export async function changeRequestStatus(
  id: string,
  formData: FormData,
): Promise<void> {
  const status = RequestStatus.safeParse(formData.get("status"));
  if (!status.success) {
    throw new Error("Invalid status.");
  }

  const updated = await setRequestStatus(id, status.data);
  if (!updated) notFound();

  refresh();
}
