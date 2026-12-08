"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { createRequest, RequestInput } from "@/lib/requests";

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
