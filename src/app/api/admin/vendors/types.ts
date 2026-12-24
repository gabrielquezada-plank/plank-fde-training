// Generated from content/entities/vendor.json by pnpm generate. Don't edit.

import { z } from "zod";

import { Vendor, VendorInput } from "@/lib/entities/vendor";

/** GET /api/admin/vendors: every vendor, the newest first. */
export const GetResponse = z.object({ vendors: z.array(Vendor) });
export type GetResponse = z.infer<typeof GetResponse>;

/** POST /api/admin/vendors: a new vendor. */
export const PostRequest = VendorInput;
export type PostRequest = z.input<typeof PostRequest>;

/** POST /api/admin/vendors: the vendor as stored. */
export const PostResponse = Vendor;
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
