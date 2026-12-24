// Generated from content/entities/location.json by pnpm generate. Don't edit.

import { io } from "next/cache";
import { z } from "zod";

import { query } from "@/lib/db";

/** A new location: what the form and the API accept. */
export const LocationInput = z.object({
  name: z
    .string({
      error: (issue) =>
        issue.input === undefined ? "Name is required." : "Name must be text.",
    })
    .trim()
    .min(1, "Name is required.")
    .max(120, "Name is at most 120 characters."),
  city: z
    .string({
      error: (issue) =>
        issue.input === undefined ? "City is required." : "City must be text.",
    })
    .trim()
    .min(1, "City is required.")
    .max(80, "City is at most 80 characters."),
  kind: z
    .enum(["warehouse", "store", "office"], {
      error: (issue) =>
        issue.input === undefined
          ? "Kind is required."
          : "Kind must be one of: warehouse, store, office.",
    })
    .default("warehouse"),
  dock_doors: z
    .number({
      error: (issue) =>
        issue.input === undefined
          ? "Dock doors is required."
          : "Dock doors must be a number.",
    })
    .optional(),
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
export type LocationInput = z.input<typeof LocationInput>;

/** A stored location. */
export const Location = z.object({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  kind: z.enum(["warehouse", "store", "office"]),
  dock_doors: z.number().nullable(),
  notes: z.string().nullable(),
  created_at: z
    .union([z.string(), z.date()])
    .transform((value) => new Date(value).toISOString()),
});
export type Location = z.infer<typeof Location>;

/** Stores a location after checking it, and returns it as stored. */
export async function createLocation(raw: LocationInput): Promise<Location> {
  const input = LocationInput.parse(raw);
  const rows = await query(
    "insert into locations (name, city, kind, dock_doors, notes) values ($1, $2, $3, $4, $5) returning *",
    [
      input.name,
      input.city,
      input.kind,
      input.dock_doors ?? null,
      input.notes ?? null,
    ],
  );
  return Location.parse(rows[0]);
}

/** Every location, the newest first. Runs at request time. */
export async function listLocations(): Promise<Location[]> {
  await io();
  const rows = await query(
    "select * from locations order by created_at desc, id",
  );
  return z.array(Location).parse(rows);
}
