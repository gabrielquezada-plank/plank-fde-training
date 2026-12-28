import { z } from "zod";

/** The roles, lowest first: each may do everything the ones before it may. */
export const ROLES = ["viewer", "agent", "admin"] as const;
export const Role = z.enum(ROLES);
export type Role = z.infer<typeof Role>;

/** What something needs: a role, or nothing at all. */
export type Access = "public" | Role;
const ACCESS: Access[] = ["public", ...ROLES];

/**
 * Whether someone with the role `has` may do what needs `needs`. No role is
 * the public's.
 */
export const permits = (has: Role | undefined, needs: Access): boolean =>
  ACCESS.indexOf(has ?? "public") >= ACCESS.indexOf(needs);

/** A person signs in through the browser; a service sends its key. */
export const USER_KINDS = ["person", "service"] as const;

/** What an admin gives to add someone. */
export const NewUser = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter a name.")
    .max(80, "80 letters at most."),
  kind: z.enum(USER_KINDS, "Choose a person or a service."),
  role: z.enum(ROLES, "Choose a role."),
});
export type NewUser = z.infer<typeof NewUser>;

export const User = NewUser.extend({ id: z.uuid() });
export type User = z.infer<typeof User>;
