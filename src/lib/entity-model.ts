import { z } from "zod";

/**
 * What an entity description in content/entities/<name>.json may say. The
 * generator (src/lib/entity-generator.ts) turns one into a table, a module,
 * an API route with its test, and a page; this schema refuses what the
 * generator can't handle, so a description never produces broken code.
 */

const Name = z
  .string()
  .regex(/^[a-z][a-z0-9_]*$/, "A name is lowercase letters, digits and _.");

const common = {
  name: Name.refine((n) => !["id", "created_at"].includes(n), {
    message: "id and created_at are added to every entity.",
  }),
  label: z.string().min(1),
  required: z.boolean().optional(),
};

export const Field = z.discriminatedUnion("type", [
  z.strictObject({
    ...common,
    type: z.literal("text"),
    max: z.number().int().positive().optional(),
    multiline: z.boolean().optional(),
    default: z.string().optional(),
  }),
  z.strictObject({
    ...common,
    type: z.literal("number"),
    default: z.number().optional(),
  }),
  z.strictObject({
    ...common,
    type: z.literal("choice"),
    options: z.array(Name).min(2),
    default: z.string().optional(),
  }),
]);
export type Field = z.infer<typeof Field>;

export const Entity = z
  .strictObject({
    /** Singular, such as vendor: the module, the types and the functions. */
    name: z
      .string()
      .regex(/^[a-z]+$/, "An entity's name is lowercase letters."),
    /** Plural, such as vendors: the table, the route and the page. */
    plural: z.string().regex(/^[a-z]+$/, "A plural is lowercase letters."),
    /** How the page names the records, such as Vendors. */
    label: z.string().min(1),
    /** employee: under /admin and /api/admin; customer: at the root. */
    access: z.enum(["employee", "customer"]),
    fields: z.array(Field).min(1),
  })
  .superRefine((entity, ctx) => {
    if (!entity.fields.some((f) => f.required))
      ctx.addIssue({
        code: "custom",
        path: ["fields"],
        message: "At least one field must be required.",
      });
    const seen = new Set<string>();
    entity.fields.forEach((field, i) => {
      if (seen.has(field.name))
        ctx.addIssue({
          code: "custom",
          path: ["fields", i, "name"],
          message: `The field "${field.name}" appears twice.`,
        });
      seen.add(field.name);
      if (
        field.type === "choice" &&
        field.default !== undefined &&
        !field.options.includes(field.default)
      )
        ctx.addIssue({
          code: "custom",
          path: ["fields", i, "default"],
          message: `"${field.default}" isn't one of ${field.name}'s options.`,
        });
      if (
        field.type === "text" &&
        field.default !== undefined &&
        field.max !== undefined &&
        field.default.length > field.max
      )
        ctx.addIssue({
          code: "custom",
          path: ["fields", i, "default"],
          message: `${field.name}'s default is longer than its max.`,
        });
    });
  });
export type Entity = z.infer<typeof Entity>;

/** What an entity's form action returns: an error to show, or a save. */
export type EntityState = { error?: string; saved?: boolean };

/**
 * A form's values as an entity's input: a field left empty isn't sent, so
 * its default applies, and a number field's text becomes a number (one that
 * isn't a number stays NaN, for the schema to refuse by name).
 */
export function fromForm(
  form: FormData,
  numbers: readonly string[],
): Record<string, unknown> {
  const input: Record<string, unknown> = {};
  for (const [key, value] of form.entries()) {
    if (typeof value !== "string" || value.trim() === "") continue;
    input[key] = numbers.includes(key) ? Number(value) : value;
  }
  return input;
}
