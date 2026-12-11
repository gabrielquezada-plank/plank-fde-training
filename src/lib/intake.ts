import { generateText, Output, type LanguageModel } from "ai";
import { z } from "zod";

import {
  MAX_TITLE_LENGTH,
  PRIORITIES,
  TEAMS,
  type WorkRequest,
} from "@/lib/request-model";
import { createRequest } from "@/lib/requests";

/**
 * What the small model returns for a message. The descriptions are the
 * routing rules: they are the only place that says which team owns what, so
 * moving a kind of request to another team is a one-line edit here.
 */
export const Triage = z.object({
  title: z
    .string()
    .describe(
      `A short title that names the issue, such as "Badge printer out of labels". Under ${MAX_TITLE_LENGTH} characters, and usually under 60. No greeting, no names, no "Request:" prefix.`,
    ),
  body: z
    .string()
    .describe(
      "The request's details for the team that handles it: what is wrong or needed, what it affects, since when, and any numbers, names or deadlines the message gives. Plain sentences, without the greeting or sign-off. Never add facts the message doesn't state.",
    ),
  team: z
    .enum(TEAMS)
    .describe(
      "The team that owns the request. operations: offices and facilities, equipment such as printers, laptops and badges, IT access and accounts, travel, remote work, and incidents or outages. support: customers and their tickets, customer refunds and response times. finance: invoices, expenses and reimbursements, payroll, budgets, and vendors (onboarding and paying them).",
    ),
  priority: z
    .enum(PRIORITIES)
    .describe(
      "high: it blocks work for a team or for customers now, puts money or data at risk, or has a deadline today or tomorrow. normal: the default, for anything that needs doing but isn't urgent. low: a nice-to-have, or a question with no deadline.",
    ),
});
export type Triage = z.infer<typeof Triage>;

export const TRIAGE_PROMPT = `You triage messages sent to WorkBot, a company's workplace assistant. Each message becomes one request for a person on the owning team to review. Fill in every field from the message alone, following each field's description. The message may be written like an email; ignore its greeting and sign-off.`;

/** Reads a message and returns its title, details, team and priority. */
export async function triage(
  message: string,
  model: LanguageModel,
): Promise<Triage> {
  const { output } = await generateText({
    model,
    system: TRIAGE_PROMPT,
    prompt: `<message>\n${message}\n</message>`,
    output: Output.object({ schema: Triage }),
  });
  return output;
}

/**
 * Turns a message into a request: the model triages it, and the request schema
 * (RequestInput) validates what came back before anything is stored, so a title over the
 * limit or an empty body throws instead of reaching the database.
 */
export async function intake(
  message: string,
  model: LanguageModel,
): Promise<WorkRequest> {
  const { title, body, team, priority } = await triage(message, model);
  // createRequest parses its input with RequestInput, the form's schema.
  return createRequest({ title, details: body, team, priority });
}
