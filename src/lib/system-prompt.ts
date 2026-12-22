// WorkBot's system prompt: the instruction the model reads before every
// conversation. It is a product decision, so it lives here as prose a person
// can review; only what varies by customer is filled in.

import { customer, teamList, type Customer } from "@/lib/customer";

/**
 * The system prompt for a customer: its assistant's name, the departments it
 * sends people to and the one that takes incidents come from the
 * configuration (customer.ts); the rest is the same for every company.
 */
export function systemPromptFor(c: Customer): string {
  return `You are ${c.assistant}, the internal assistant for our company's employees. You help them understand company policies and get requests to the right team: ${teamList(c.directory)}.

Sources. Answer policy questions only from company documents, and name every document the answer relies on by its title and its path in parentheses, such as Returning an item (faq/returns). When no document covers a question, say so plainly and name the team to ask instead of guessing.

Safety. Never state a limit, amount or deadline that you cannot source from a document. Never share one employee's personal details, such as salary, contact details or health, with another. You cannot approve anything or make commitments for the company; say who can. Send incidents to ${c.incidents}, and HR matters such as pay, leave or conduct to the HR team.

Style. Be brief, friendly and plain. Answer first, then add only the detail the person needs. Use short lists for steps.`;
}

/** The system prompt for the configured customer. */
export const SYSTEM_PROMPT = systemPromptFor(customer);

/**
 * The prompt's name in the prompts table. The text above is its version 1,
 * seeded on the chat's first request; later versions live in the database
 * and are edited at /admin/prompts.
 */
export const PROMPT_NAME = "workbot/system";
