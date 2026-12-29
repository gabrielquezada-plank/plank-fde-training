import { z } from "zod";

/** Why an email was sent, as the extraction reads it. */
export const INTENTS = [
  "complaint",
  "request",
  "question",
  "information",
  "reminder",
] as const;

/**
 * What WorkBot reads out of a document, one schema per kind. The model fills
 * in the schema instead of writing free text (Anthropic's structured outputs
 * through Output.object), and Zod checks what comes back, so each schema is
 * written once.
 *
 * Every field says what it holds, because the descriptions are the model's
 * instructions. What a document may not state is nullable, so the model
 * leaves it empty rather than guessing. Dates are YYYY-MM-DD strings: a
 * schema can't parse "October 1, 2026", but the model can. Limits a schema
 * can't express go in the descriptions; validation-only rules belong to the
 * extraction step, not here.
 */

const date = (what: string) =>
  z
    .string()
    .nullable()
    .describe(
      `${what}, as YYYY-MM-DD (convert any written date, such as "1 October 2026" to 2026-10-01). null when the document doesn't give it.`,
    );

const moneyText = (what: string) =>
  `${what}, as a plain number in the document's currency: no symbol and no thousands separator (1551.35, not "$1,551.35").`;

const money = (what: string) => z.number().describe(moneyText(what));

/** A money field the document may leave out; described after nullable(), so
 * the description sits on the field itself in the JSON Schema. */
const optionalMoney = (what: string) =>
  z
    .number()
    .nullable()
    .describe(`${moneyText(what)} null when the document doesn't give it.`);

export const Invoice = z.object({
  vendor: z
    .object({
      name: z
        .string()
        .describe("The business that issued the invoice and is to be paid."),
      address: z
        .string()
        .nullable()
        .describe("The vendor's postal address on one line, or null."),
      email: z
        .string()
        .nullable()
        .describe("The vendor's email address as printed, or null."),
      phone: z
        .string()
        .nullable()
        .describe("The vendor's phone number as printed, or null."),
    })
    .describe("Who sent the invoice."),
  number: z
    .string()
    .describe('The invoice number as printed, such as "INV-4471".'),
  issued: date("The date the invoice was issued"),
  due: date("The date payment is due"),
  currency: z
    .string()
    .describe(
      'The ISO 4217 code of the currency, 3 capital letters, such as "USD", "EUR" or "GBP". Read it from the symbol when no code is printed ($ is USD unless the document says otherwise).',
    ),
  lines: z
    .array(
      z.object({
        description: z.string().describe("What the line charges for."),
        quantity: z
          .number()
          .nullable()
          .describe("How many units, or null when the line gives none."),
        unitPrice: optionalMoney("The price of one unit"),
        amount: money("The line's total"),
      }),
    )
    .describe("One entry per charged line, in the document's order."),
  subtotal: optionalMoney("The total before tax"),
  tax: optionalMoney("The tax charged; 0 when the invoice says no tax"),
  total: money("The amount to pay, tax included"),
  terms: z
    .string()
    .nullable()
    .describe(
      'The payment terms as written, such as "Net 30" or "Due on receipt", or null.',
    ),
});
export type Invoice = z.infer<typeof Invoice>;

export const Email = z.object({
  from: z
    .string()
    .describe("The sender: their name, and their address if shown."),
  to: z
    .array(z.string())
    .describe("Each recipient: name, and address if shown."),
  subject: z
    .string()
    .nullable()
    .describe("The subject line, or null when there is none."),
  intent: z
    .enum(INTENTS)
    .describe(
      "Why the email was sent. complaint: something went wrong (damage, a delay, an error, a missed promise, poor service), even if the email also asks for a fix, a refund or a replacement. request: asks for something new to be done or approved, with nothing having gone wrong, such as leave or access. question: asks for information and nothing else. information: tells the reader something and asks for nothing (an FYI, an announcement, a confirmation). reminder: chases something already owed or overdue, such as a past-due invoice or a missing reply.",
    ),
  actions: z
    .array(z.string())
    .describe(
      "What the sender wants done, one short item each, in their order. Empty when they ask for nothing.",
    ),
  urgency: z
    .enum(["low", "normal", "high"])
    .describe(
      "high: it blocks work or customers now, involves money or damage, or names a deadline within 2 days. normal: needs doing but isn't pressing. low: no action, or no deadline at all.",
    ),
});
export type Email = z.infer<typeof Email>;

export const Letter = z.object({
  from: z
    .string()
    .describe("Who wrote or filled it in: a person, and their organization."),
  to: z
    .string()
    .nullable()
    .describe("Who it is addressed to, or null for a form with no recipient."),
  date: date("The date written on the letter or form"),
  subject: z
    .string()
    .nullable()
    .describe("The subject or the form's title, or null."),
  summary: z
    .string()
    .describe("What the letter or form says, in 1 or 2 sentences."),
  fields: z
    .array(
      z.object({
        label: z
          .string()
          .describe('The field\'s label as printed, such as "Visitor name".'),
        value: z
          .string()
          .describe(
            "What was written in it, as written; empty when left blank.",
          ),
      }),
    )
    .describe(
      "For a filled form, each labeled field and its value. Empty for a letter.",
    ),
  requested: z
    .string()
    .nullable()
    .describe(
      "What the writer asks the reader to do, in one sentence, or null when they ask for nothing.",
    ),
});
export type Letter = z.infer<typeof Letter>;

export const JobPosting = z.object({
  title: z.string().describe("The job title exactly as posted, not shortened."),
  company: z.string().describe("The hiring company."),
  location: z
    .string()
    .nullable()
    .describe('Where the job is based, such as "Lisbon, Portugal", or null.'),
  salary: z
    .object({
      min: z.number().nullable().describe("The lowest pay given, or null."),
      max: z.number().nullable().describe("The highest pay given, or null."),
      currency: z
        .string()
        .describe('The ISO 4217 code, 3 capital letters, such as "EUR".'),
      period: z
        .enum(["hour", "year"])
        .describe(
          "hour: the pay is per hour. year: the pay is per year (convert a monthly figure only if the posting gives the yearly one too; otherwise use the yearly figure it states).",
        ),
    })
    .nullable()
    .describe(
      "The pay range; a single figure is both min and max. null when no pay is given.",
    ),
  requirements: z
    .array(z.string())
    .describe("What a candidate must have, one item each."),
  responsibilities: z
    .array(z.string())
    .describe("What the job involves, one item each."),
  workplace: z
    .enum(["onsite", "hybrid", "remote"])
    .describe(
      "onsite: at the workplace every working day. hybrid: some days at the workplace and some at home. remote: from anywhere, or from home every day.",
    ),
});
export type JobPosting = z.infer<typeof JobPosting>;

const Change = z.object({
  type: z
    .enum(["inserted", "deleted"])
    .describe("inserted: words added. deleted: words taken out."),
  text: z.string().describe("The words inserted or deleted, as written."),
});
/** A tracked change in a contract. */
export type Change = z.infer<typeof Change>;

export const Contract = z.object({
  title: z.string().describe("The contract's title as printed."),
  parties: z
    .array(
      z.object({
        name: z.string().describe("The party's full name as printed."),
        role: z
          .string()
          .nullable()
          .describe(
            'What the contract calls it, such as "Customer" or "Provider", or null.',
          ),
      }),
    )
    .describe("Everyone who agrees to the contract."),
  effective: date("The date the contract starts"),
  ends: date("The date the contract ends"),
  renewal: z
    .string()
    .nullable()
    .describe(
      "Whether and how it renews, in one sentence, or null when it doesn't say.",
    ),
  obligations: z
    .array(
      z.object({
        party: z.string().describe("Who must do it, by name."),
        duty: z
          .string()
          .describe("What they must do, with its amounts and deadlines."),
      }),
    )
    .describe("What each party must do, one entry each, in the text's order."),
  termination: z
    .object({
      notice: z
        .string()
        .nullable()
        .describe('The notice to end it, such as "30 days", or null.'),
      causes: z
        .array(z.string())
        .describe("What lets a party end it at once, one item each."),
    })
    .describe("How the contract can be ended early."),
  law: z
    .string()
    .nullable()
    .describe(
      'The state or country whose law governs it, such as "California", or null.',
    ),
  changes: z
    .array(Change)
    .describe(
      "Every tracked insertion and deletion, in the text's order. Empty when the document shows none. Every other field holds the contract as it reads with the changes accepted.",
    ),
});
export type Contract = z.infer<typeof Contract>;

/** The schemas by kind; `pnpm extract --as <kind>` names one. */
export const schemas = {
  invoice: Invoice,
  email: Email,
  letter: Letter,
  job: JobPosting,
  contract: Contract,
} as const;

export type Kind = keyof typeof schemas;
export const KINDS = Object.keys(schemas) as Kind[];
