// The customer WorkBot is set up for: what varies from one company to the
// next, read from content/customers/<CUSTOMER>.json and checked when this
// module loads, so a wrong file fails at start, naming the field. It reads a
// file chosen at start, so it is server code: a Client Component gets what it
// needs as props.

import { readFileSync } from "node:fs";
import path from "node:path";

import { z } from "zod";

import defaults from "../../content/defaults.json";
import { INTENTS, KINDS } from "@/lib/document-model";
import { CUSTOMER, ROUTES } from "@/lib/env";
import { Overrides, resolve, Settings } from "@/lib/settings";

/** The badge colors a team may take; the classes for each are in code. */
export const COLORS = ["sky", "violet", "teal", "indigo", "pink"] as const;
/** The badge icons a team may take. */
export const ICONS = ["wrench", "headset", "dollar", "users", "box"] as const;

const Team = z.strictObject({
  id: z.string().regex(/^[a-z]+$/, "A team id is lowercase letters a to z."),
  label: z.string().min(1),
  /** What gets filed to the team, for triage. */
  handles: z.string().min(1),
  color: z.enum(COLORS),
  icon: z.enum(ICONS),
});

const Phone = z
  .string()
  .regex(/^\+[1-9]\d{6,14}$/, "Write a number as +15105550142.");

export const Customer = z
  .strictObject({
    name: z.string().min(1),
    /** What the company is, as a clause after its name. */
    description: z.string().min(1),
    assistant: z.string().min(1),
    /** The teams a request is filed to. */
    teams: z.array(Team).min(1),
    /** Where a document of each kind is filed, and an email by its intent. */
    filing: z.strictObject({
      kinds: z.record(z.enum(KINDS), z.string()),
      intents: z.partialRecord(z.enum(INTENTS), z.string()),
    }),
    /** The team that hears WorkBot's alerts. */
    alerts: z.string(),
    /** The team that looks after customers, which gets the hand-offs. */
    handOffs: z.string(),
    /** The departments that may own a knowledge document. */
    departments: z.array(z.string().min(1)).min(1),
    /** The departments the assistant sends people to. */
    directory: z.array(z.string()).min(1),
    /** The department that takes incidents. */
    incidents: z.string(),
    /** The knowledge sections customers may read. */
    customerSections: z.array(z.string()).min(1),
    /** The research desk's subjects: a question must name one. */
    remit: z.array(z.string().regex(/^[a-z]+$/)).min(1),
    /** WorkBot's own phone numbers, for people to write to. */
    numbers: z
      .strictObject({ whatsapp: Phone.optional(), sms: Phone.optional() })
      .default({}),
    /** What this customer changes from the product's defaults. */
    settings: Overrides.optional(),
  })
  .superRefine((c, ctx) => {
    const ids = c.teams.map((t) => t.id);
    ids.forEach((id, i) => {
      if (ids.indexOf(id) !== i)
        ctx.addIssue({
          code: "custom",
          path: ["teams", i, "id"],
          message: `The team "${id}" is named twice.`,
        });
    });
    const team = (path: (string | number)[], id: string | undefined) => {
      if (id !== undefined && !ids.includes(id))
        ctx.addIssue({
          code: "custom",
          path,
          message: `"${id}" is no team; the teams are ${ids.join(", ")}.`,
        });
    };
    for (const [kind, id] of Object.entries(c.filing.kinds))
      team(["filing", "kinds", kind], id);
    for (const [intent, id] of Object.entries(c.filing.intents))
      team(["filing", "intents", intent], id);
    team(["alerts"], c.alerts);
    team(["handOffs"], c.handOffs);
    const department = (path: (string | number)[], name: string) => {
      if (!c.departments.includes(name))
        ctx.addIssue({
          code: "custom",
          path,
          message: `"${name}" is no department; they are ${c.departments.join(", ")}.`,
        });
    };
    c.directory.forEach((name, i) => department(["directory", i], name));
    department(["incidents"], c.incidents);
  });
export type Customer = z.infer<typeof Customer>;

/** The folder of customer files, one content/customers/<id>.json each. */
export const CUSTOMERS_DIR = path.join(process.cwd(), "content", "customers");

/**
 * A customer's file, parsed. A missing file or a wrong field throws with the
 * file's name and the field's path rather than starting with a default.
 */
export function loadCustomer(id: string, dir = CUSTOMERS_DIR): Customer {
  const name = `content/customers/${id}.json`;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path.join(dir, `${id}.json`), "utf8"));
  } catch (error) {
    throw new Error(
      `CUSTOMER is "${id}", but ${name} can't be read: ${(error as Error).message}`,
    );
  }
  const parsed = Customer.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`${name} is invalid:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}

/** The customer this deployment serves, named by CUSTOMER. */
export const customer = loadCustomer(CUSTOMER);

/**
 * What this deployment does: the product's defaults, then the customer's
 * overrides, then ROUTES, resolved once at start (settings.ts).
 */
export const settings = resolve(Settings.parse(defaults), customer.settings, {
  ROUTES,
});

/** Joins names into a phrase: "A, B or C". */
export function teamList(names: readonly string[], last = "or"): string {
  return names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} ${last} ${names.at(-1)}`;
}
