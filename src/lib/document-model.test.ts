import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  Email,
  Invoice,
  JobPosting,
  Contract,
  KINDS,
  Letter,
  schemas,
} from "@/lib/document-model";

const INVOICE = {
  vendor: {
    name: "Acme Supplies Co.",
    address: null,
    email: null,
    phone: null,
  },
  number: "INV-4471",
  issued: "2026-10-01",
  due: "2026-10-31",
  currency: "USD",
  lines: [
    {
      description: "Steel shelving unit, 5 tier",
      quantity: 4,
      unitPrice: 310,
      amount: 1240,
    },
    {
      description: "Delivery and assembly",
      quantity: null,
      unitPrice: null,
      amount: 180,
    },
  ],
  subtotal: 1420,
  tax: 131.35,
  total: 1551.35,
  terms: "Net 30",
};

const EMAIL = {
  from: "Priya Shah <priya@northwind.example>",
  to: ["orders@workbot.example"],
  subject: "Damaged delivery, order 5521",
  intent: "complaint",
  actions: ["Send 3 replacement chairs", "Collect the damaged ones"],
  urgency: "high",
};

const LETTER = {
  from: "Tomás Reyes, Harbor Logistics",
  to: null,
  date: "2026-10-12",
  subject: "Visitor sign-in form",
  summary: "A visitor signed in for a site inspection.",
  fields: [{ label: "Visitor name", value: "Tomás Reyes" }],
  requested: null,
};

const JOB = {
  title: "Senior Warehouse Operations Coordinator",
  company: "Northwind Traders",
  location: "Porto, Portugal",
  salary: { min: 38000, max: 45000, currency: "EUR", period: "year" },
  requirements: ["3 years in warehouse operations"],
  responsibilities: ["Plan the weekly shifts"],
  workplace: "hybrid",
};

/** Every property, at any depth, of a JSON Schema object. */
function properties(
  schema: Record<string, unknown>,
  path = "",
): [string, Record<string, unknown>][] {
  const found: [string, Record<string, unknown>][] = [];
  const visit = (node: Record<string, unknown>, at: string) => {
    for (const option of (node.anyOf as Record<string, unknown>[]) ?? []) {
      visit(option, at);
    }
    if (node.items) visit(node.items as Record<string, unknown>, `${at}[]`);
    const props = node.properties as Record<string, Record<string, unknown>>;
    for (const [name, child] of Object.entries(props ?? {})) {
      found.push([`${at}.${name}`, child]);
      visit(child, `${at}.${name}`);
    }
  };
  visit(schema, path);
  return found;
}

describe("document schemas", () => {
  it("has the 5 kinds, keyed for --as", () => {
    expect(KINDS).toEqual(["invoice", "email", "letter", "job", "contract"]);
    expect(schemas).toEqual({
      invoice: Invoice,
      email: Email,
      letter: Letter,
      job: JobPosting,
      contract: Contract,
    });
  });

  it("accepts a record of each kind, with null where a document is silent", () => {
    expect(Invoice.parse(INVOICE)).toEqual(INVOICE);
    expect(Email.parse(EMAIL)).toEqual(EMAIL);
    expect(Letter.parse(LETTER)).toEqual(LETTER);
    expect(JobPosting.parse(JOB)).toEqual(JOB);
    expect(
      JobPosting.parse({ ...JOB, salary: null, location: null }).salary,
    ).toBeNull();
  });

  it("rejects a value outside an enum, and a string where a number belongs", () => {
    expect(Email.safeParse({ ...EMAIL, intent: "rant" }).success).toBe(false);
    expect(Email.safeParse({ ...EMAIL, urgency: "urgent" }).success).toBe(
      false,
    );
    expect(JobPosting.safeParse({ ...JOB, workplace: "office" }).success).toBe(
      false,
    );
    expect(Invoice.safeParse({ ...INVOICE, total: "1,551.35" }).success).toBe(
      false,
    );
  });

  it("describes every field the model fills in, and defines each enum value", () => {
    for (const [kind, schema] of Object.entries(schemas)) {
      const json = z.toJSONSchema(schema) as Record<string, unknown>;
      for (const [path, property] of properties(json, kind)) {
        expect(property.description, path).toEqual(expect.any(String));
      }
    }
    const intent = Email.shape.intent;
    for (const value of intent.options) {
      expect(intent.description).toContain(`${value}:`);
    }
    // The definition that keeps a damaged delivery from reading as a request.
    expect(intent.description).toMatch(
      /complaint: something went wrong[^.]*even if the email also asks for a fix/,
    );
  });

  it("asks for dates as YYYY-MM-DD strings", () => {
    const json = z.toJSONSchema(Invoice) as {
      properties: Record<string, { description: string }>;
    };
    expect(json.properties.due.description).toMatch(/YYYY-MM-DD/);
    expect(Invoice.safeParse({ ...INVOICE, due: new Date() }).success).toBe(
      false,
    );
  });
});
