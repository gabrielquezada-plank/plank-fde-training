// The customer WorkBot is set up for: what varies from one company to the
// next, read from content/customer.json and checked when this module loads,
// so a wrong file fails at start. It imports no server code, so Client
// Components may import it; the bundler ships the JSON with them.

import { z } from "zod";

import file from "../../content/customer.json";
import { INTENTS, KINDS } from "@/lib/document-model";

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

/** The customer WorkBot runs for. */
export const customer = Customer.parse(file);

/** Joins names into a phrase: "A, B or C". */
export function teamList(names: readonly string[], last = "or"): string {
  return names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} ${last} ${names.at(-1)}`;
}
