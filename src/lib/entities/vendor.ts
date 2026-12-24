// Generated from content/entities/vendor.json by pnpm generate. Don't edit.

import { io } from "next/cache";
import { z } from "zod";

import { query } from "@/lib/db";

/** A new vendor: what the form and the API accept. */
export const VendorInput = z.object({
  name: z
    .string({
      error: (issue) =>
        issue.input === undefined ? "Name is required." : "Name must be text.",
    })
    .trim()
    .min(1, "Name is required.")
    .max(120, "Name is at most 120 characters."),
  contact_email: z
    .string({
      error: (issue) =>
        issue.input === undefined
          ? "Contact email is required."
          : "Contact email must be text.",
    })
    .trim()
    .max(200, "Contact email is at most 200 characters.")
    .optional(),
  phone: z
    .string({
      error: (issue) =>
        issue.input === undefined
          ? "Phone is required."
          : "Phone must be text.",
    })
    .trim()
    .max(40, "Phone is at most 40 characters.")
    .optional(),
  category: z
    .enum(["supplies", "services", "freight"], {
      error: (issue) =>
        issue.input === undefined
          ? "Category is required."
          : "Category must be one of: supplies, services, freight.",
    })
    .default("supplies"),
  payment_terms_days: z
    .number({
      error: (issue) =>
        issue.input === undefined
          ? "Payment terms (days) is required."
          : "Payment terms (days) must be a number.",
    })
    .default(30),
  notes: z
    .string({
      error: (issue) =>
        issue.input === undefined
          ? "Notes is required."
          : "Notes must be text.",
    })
    .trim()
    .max(2000, "Notes is at most 2000 characters.")
    .optional(),
});
export type VendorInput = z.input<typeof VendorInput>;

/** A stored vendor. */
export const Vendor = z.object({
  id: z.string(),
  name: z.string(),
  contact_email: z.string().nullable(),
  phone: z.string().nullable(),
  category: z.enum(["supplies", "services", "freight"]),
  payment_terms_days: z.number(),
  notes: z.string().nullable(),
  created_at: z
    .union([z.string(), z.date()])
    .transform((value) => new Date(value).toISOString()),
});
export type Vendor = z.infer<typeof Vendor>;

/** Stores a vendor after checking it, and returns it as stored. */
export async function createVendor(raw: VendorInput): Promise<Vendor> {
  const input = VendorInput.parse(raw);
  const rows = await query(
    "insert into vendors (name, contact_email, phone, category, payment_terms_days, notes) values ($1, $2, $3, $4, $5, $6) returning *",
    [
      input.name,
      input.contact_email ?? null,
      input.phone ?? null,
      input.category,
      input.payment_terms_days,
      input.notes ?? null,
    ],
  );
  return Vendor.parse(rows[0]);
}

/** Every vendor, the newest first. Runs at request time. */
export async function listVendors(): Promise<Vendor[]> {
  await io();
  const rows = await query(
    "select * from vendors order by created_at desc, id",
  );
  return z.array(Vendor).parse(rows);
}
