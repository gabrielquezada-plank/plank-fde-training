"use server";

import { refresh } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";

import { track } from "@/lib/analytics";
import { RequestInput, RequestStatus } from "@/lib/request-model";
import {
  createRequest,
  deleteRequest,
  getRequest,
  updateRequest,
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

  const request = await createRequest(parsed.data);
  await track("request_submitted", {
    requestId: request.id,
    team: request.team,
    priority: request.priority,
    channel: "form",
  });
  redirect("/requests");
}

/**
 * The status buttons' Server Action. Each button binds the request id and its
 * own status. Anyone can POST to an action with any bound values, so both are
 * checked here: a status outside the enum throws before anything changes, and
 * an unknown id answers with a 404. refresh() re-renders the page in the same
 * response, so it shows the new badge and buttons.
 */
export async function setStatus(id: string, status: unknown): Promise<void> {
  const parsed = RequestStatus.safeParse(status);
  if (!parsed.success) {
    throw new Error("Invalid status.");
  }

  // Read the status first, so the event says where the request came from.
  const previous = await getRequest(id);
  if (!previous) notFound();

  const updated = await updateRequest(id, parsed.data);
  if (!updated) notFound();

  await track("request_status_changed", {
    requestId: updated.id,
    team: updated.team,
    status: updated.status,
    previousStatus: previous.status,
  });

  refresh();
}

/**
 * The admin console's Delete button. Deletes the request for good, which
 * anyone could POST to, so the id is checked as a string here and as a UUID
 * by deleteRequest: an unknown or invalid id deletes nothing. The event
 * records what was deleted, and refresh() re-renders the list without it.
 */
export async function removeRequest(id: unknown): Promise<void> {
  if (typeof id !== "string") return;
  const deleted = await deleteRequest(id);
  if (!deleted) return;

  await track("request_deleted", {
    requestId: deleted.id,
    team: deleted.team,
    status: deleted.status,
  });

  refresh();
}
