// Generated from content/entities/location.json by pnpm generate. Don't edit.

"use server";

import { refresh } from "next/cache";

import { requireUser } from "@/lib/auth";
import { createLocation, LocationInput } from "@/lib/entities/location";
import { fromForm, type EntityState } from "@/lib/entity-model";

/** Adds a location from the form; a refused field comes back by name. */
export async function addLocation(
  _state: EntityState,
  form: FormData,
): Promise<EntityState> {
  await requireUser("agent");
  const input = LocationInput.safeParse(fromForm(form, ["dock_doors"]));
  if (!input.success) return { error: input.error.issues[0].message };
  try {
    await createLocation(input.data);
  } catch (error) {
    console.error("addLocation:", error);
    return { error: "WorkBot couldn't save the location. Try again." };
  }
  refresh();
  return { saved: true };
}
