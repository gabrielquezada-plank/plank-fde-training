// Generated from content/entities/vendor.json by pnpm generate. Don't edit.

"use server";

import { refresh } from "next/cache";

import { requireUser } from "@/lib/auth";
import { createVendor, VendorInput } from "@/lib/entities/vendor";
import { fromForm, type EntityState } from "@/lib/entity-model";

/** Adds a vendor from the form; a refused field comes back by name. */
export async function addVendor(
  _state: EntityState,
  form: FormData,
): Promise<EntityState> {
  await requireUser("agent");
  const input = VendorInput.safeParse(fromForm(form, ["payment_terms_days"]));
  if (!input.success) return { error: input.error.issues[0].message };
  try {
    await createVendor(input.data);
  } catch (error) {
    console.error("addVendor:", error);
    return { error: "WorkBot couldn't save the vendor. Try again." };
  }
  refresh();
  return { saved: true };
}
