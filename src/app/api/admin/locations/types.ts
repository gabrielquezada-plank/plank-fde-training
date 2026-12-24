// Generated from content/entities/location.json by pnpm generate. Don't edit.

import { z } from "zod";

import { Location, LocationInput } from "@/lib/entities/location";

/** GET /api/admin/locations: every location, the newest first. */
export const GetResponse = z.object({ locations: z.array(Location) });
export type GetResponse = z.infer<typeof GetResponse>;

/** POST /api/admin/locations: a new location. */
export const PostRequest = LocationInput;
export type PostRequest = z.input<typeof PostRequest>;

/** POST /api/admin/locations: the location as stored. */
export const PostResponse = Location;
export type PostResponse = z.infer<typeof PostResponse>;

/** 400 for an invalid body or one that is not JSON, with one issue per problem. */
export const BadRequest = z.object({
  issues: z.array(
    z.object({
      code: z.string(),
      path: z.array(z.union([z.string(), z.number()])),
      message: z.string(),
    }),
  ),
});
export type BadRequest = z.infer<typeof BadRequest>;
