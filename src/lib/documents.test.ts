import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { WORD } from "@/lib/files";
import { AGREEMENT, docxFrom } from "@/lib/fixtures/docx";
import { pdfOf } from "@/lib/fixtures/pdf";
import { findContacts } from "@/lib/tickets";

import { track } from "@/lib/analytics";
import { query } from "@/lib/db";
import type { Email, Invoice, JobPosting, Letter } from "@/lib/document-model";
import {
  ingest,
  listDocuments,
  saveDocument,
  toReview,
  toRequest,
} from "@/lib/documents";
import { RATE_LIMIT_PER_HOUR } from "@/lib/env";
import { TESTER } from "@/lib/fixtures/signed-in";
import { submitDocument } from "@/lib/request-actions";
import { createRequest, deleteRequest, getRequest } from "@/lib/requests";

vi.mock("@/lib/auth", async () =>
  (await import("@/lib/fixtures/signed-in")).signedIn(),
);

const model = vi.hoisted(() => ({ current: undefined as unknown }));
vi.mock("@/lib/routing", async (original) => ({
  ...(await original<typeof import("@/lib/routing")>()),
  modelFor: () => model.current,
}));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(async () => {}) }));
// No visitor cookie and no request headers outside a real request.
vi.mock("@/lib/visitor", async (original) => ({
  ...(await original<typeof import("@/lib/visitor")>()),
  visitorId: async () => "tester",
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

/** A model that answers each call with the next of the given JSON values. */
function scripted(...replies: unknown[]) {
  const calls: unknown[] = [];
  let index = 0;
  const mock = new MockLanguageModelV4({
    doGenerate: async ({ prompt }) => {
      calls.push(prompt);
      return {
        content: [{ type: "text", text: JSON.stringify(replies[index++]) }],
        finishReason: { unified: "stop", raw: undefined },
        usage: {
          inputTokens: {
            total: 1000,
            noCache: 1000,
            cacheRead: undefined,
            cacheWrite: undefined,
          },
          outputTokens: { total: 100, text: 100, reasoning: undefined },
        },
        warnings: [],
      };
    },
  });
  return { mock, calls };
}

const INVOICE: Invoice = {
  vendor: {
    name: "Acme Supplies Co.",
    address: "120 Harbor Road, Oakland",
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
      quantity: 1,
      unitPrice: 180,
      amount: 180,
    },
  ],
  subtotal: 1420,
  tax: 131.35,
  total: 1551.35,
  terms: "Net 30",
};

const EMAIL: Email = {
  from: "Priya Shah <priya@northwind.example>",
  to: ["orders@acme-supplies.example"],
  subject: "Order 5521 arrived damaged",
  intent: "complaint",
  actions: ["Send 3 replacement chairs by Friday", "Collect the damaged ones"],
  urgency: "high",
};

const JOB: JobPosting = {
  title: "Forklift Operator (Night Shift)",
  company: "Harbor Logistics",
  location: "Oakland, CA",
  salary: { min: 24, max: 28, currency: "USD", period: "hour" },
  requirements: ["Forklift certification"],
  responsibilities: ["Load and unload trailers"],
  workplace: "onsite",
};

const LETTER: Letter = {
  from: "Tomás Reyes, Harbor Logistics",
  to: null,
  date: "2026-10-12",
  subject: "Visitor sign-in",
  summary: "A visitor signed in for a site inspection.",
  fields: [
    { label: "Visitor name", value: "Tomás Reyes" },
    { label: "Approved by", value: "" },
  ],
  requested: null,
};

const scores = (data: object, low: string[] = []) =>
  Object.keys(data).map((field) => ({
    field,
    score: low.includes(field) ? 0.4 : 0.95,
  }));

beforeEach(async () => {
  await query("delete from requests");
  await query("delete from rate_limits");
  vi.mocked(track).mockClear();
});

describe("toRequest", () => {
  it("sends an invoice to finance, titled with the vendor, number and total", () => {
    const request = toRequest({ type: "invoice", data: INVOICE });
    expect(request).toMatchObject({
      title: "Pay Acme Supplies Co. invoice INV-4471, USD 1,551.35",
      team: "finance",
      priority: "normal",
    });
    expect(request.details).toContain("Due: 2026-10-31");
    expect(request.details).toContain(
      "- Steel shelving unit, 5 tier: USD 1,240.00",
    );
  });

  it("sends a complaint to support with its urgency, and a request to operations", () => {
    expect(toRequest({ type: "email", data: EMAIL })).toMatchObject({
      title: "Complaint: Order 5521 arrived damaged",
      team: "support",
      priority: "high",
    });
    expect(
      toRequest({
        type: "email",
        data: { ...EMAIL, intent: "question", urgency: "low" },
      }),
    ).toMatchObject({ team: "support", priority: "low" });
    expect(
      toRequest({
        type: "email",
        data: { ...EMAIL, intent: "request", subject: null, urgency: "normal" },
      }),
    ).toMatchObject({
      title: "Request: email from Priya Shah <priya@northwind.example>",
      team: "operations",
      priority: "normal",
    });
  });

  it("sends a job posting and a form to operations", () => {
    const job = toRequest({ type: "job", data: JOB });
    expect(job).toMatchObject({
      title: "Job posting: Forklift Operator (Night Shift) at Harbor Logistics",
      team: "operations",
      priority: "normal",
    });
    expect(job.details).toContain("Pay: USD 24–28 per hour");

    const form = toRequest({ type: "letter", data: LETTER });
    expect(form).toMatchObject({
      title: "Visitor sign-in",
      team: "operations",
    });
    expect(form.details).toContain("- Approved by: (blank)");
  });

  it("cuts a title and details to their limits", () => {
    const request = toRequest({
      type: "email",
      data: { ...EMAIL, subject: "x".repeat(300), actions: ["y".repeat(6000)] },
    });
    expect(request.title).toHaveLength(120);
    expect(request.title.endsWith("…")).toBe(true);
    expect(request.details.length).toBeLessThanOrEqual(5000);
  });
});

describe("ingest", () => {
  it("classifies, extracts with that kind's schema, files the request and keeps the record", async () => {
    const { mock, calls } = scripted(
      { kind: "invoice" },
      { data: INVOICE, confidence: scores(INVOICE, ["terms"]) },
    );

    const { request, document, usage } = await ingest(
      { kind: "text", text: "Invoice INV-4471 from Acme Supplies Co." },
      "acme-INV-4471.pdf",
      mock,
    );

    expect(calls).toHaveLength(2);
    expect(usage).toEqual({ inputTokens: 2000, outputTokens: 200 });
    expect(await getRequest(request.id)).toMatchObject({
      title: "Pay Acme Supplies Co. invoice INV-4471, USD 1,551.35",
      team: "finance",
      status: "open",
    });
    expect(document).toMatchObject({
      requestId: request.id,
      type: "invoice",
      name: "acme-INV-4471.pdf",
      data: INVOICE,
      review: ["terms"],
    });
    expect(document.confidence.total).toBe(0.95);
    // In the schema's order, though jsonb stores keys shortest first.
    const [listed] = await listDocuments(request.id);
    expect(Object.keys(listed.data)).toEqual(Object.keys(INVOICE));
    expect(Object.keys((listed.data.lines as object[])[0])).toEqual([
      "description",
      "quantity",
      "unitPrice",
      "amount",
    ]);
    expect(await listDocuments(request.id)).toEqual([document]);
  });
});

describe("ingest's path", () => {
  it("sends a text PDF to both calls as text and a scan as the file, and keeps which", async () => {
    const words =
      "Invoice INV-4471 from Acme Supplies Co., total USD 1,551.35, net 30";
    for (const [text, path] of [
      [words, "text"],
      ["", "file"],
    ] as const) {
      const { mock, calls } = scripted(
        { kind: "invoice" },
        { data: INVOICE, confidence: scores(INVOICE) },
      );
      const { request } = await ingest(
        { kind: "file", data: pdfOf(text), mediaType: "application/pdf" },
        "acme.pdf",
        mock,
      );
      expect(calls).toHaveLength(2);
      for (const call of calls) {
        const sent = JSON.stringify(call);
        expect(sent.includes(words)).toBe(path === "text");
        expect(sent.includes('"application/pdf"')).toBe(path === "file");
      }
      expect((await listDocuments(request.id))[0].path).toBe(path);
    }
  });
});

describe("ingest of a Word contract", () => {
  it("files it with the new law, and takes the changes from the text, not the model", async () => {
    const contract = {
      title: "Vehicle Tracking Subscription Agreement",
      parties: [
        { name: "Fieldstone Supply", role: "Customer" },
        { name: "Routewise Telematics, Inc.", role: "Provider" },
      ],
      effective: "2026-10-01",
      ends: "2027-09-30",
      renewal: "Renews for 12-month terms.",
      obligations: [{ party: "Fieldstone Supply", duty: "Pay $54 a vehicle" }],
      termination: { notice: "30 days", causes: ["Insolvency"] },
      law: "California",
      // The model missed the deletions.
      changes: [{ type: "inserted", text: "California" }],
    };
    const { mock, calls } = scripted(
      { kind: "contract" },
      { data: contract, confidence: scores(contract, ["changes"]) },
    );
    const { request, document } = await ingest(
      { kind: "file", data: docxFrom(AGREEMENT, "Dana"), mediaType: WORD },
      "routewise.docx",
      mock,
    );

    expect(JSON.stringify(calls[1])).toContain("[-Delaware-][+California+]");
    expect(request).toMatchObject({
      title: "Review contract: Vehicle Tracking Subscription Agreement",
      team: "finance",
    });
    expect(request.details).toContain("Governing law: California");
    expect(request.details).toContain("- deleted: Delaware");
    expect(document).toMatchObject({ path: "text", review: [] });
    expect(document.data).toMatchObject({
      law: "California",
      changes: [
        { type: "deleted", text: "60" },
        { type: "inserted", text: "30" },
        { type: "deleted", text: "Delaware" },
        { type: "inserted", text: "California" },
      ],
    });
  });
});

describe("ingest when the record can't be saved", () => {
  it("removes the request it created, so a retry doesn't file it twice", async () => {
    const { mock } = scripted(
      { kind: "invoice" },
      // Valid for the schema, but jsonb can't store a NUL character.
      {
        data: {
          ...INVOICE,
          vendor: {
            name: "Acme Supplies Co.",
            address: "Pier\u0000 9",
            email: null,
            phone: null,
          },
        },
        confidence: scores(INVOICE),
      },
    );

    await expect(
      ingest({ kind: "text", text: "Invoice" }, "a.pdf", mock),
    ).rejects.toThrow();
    expect(await query("select id from requests")).toEqual([]);
  });
});

describe("the documents table", () => {
  it("stores the record as JSON, not as a string, and is deleted with its request", async () => {
    const request = await createRequest({
      title: "Doc",
      details: "Doc",
      team: "finance",
    });
    await saveDocument({
      requestId: request.id,
      type: "invoice",
      name: "a.pdf",
      data: INVOICE,
      confidence: { total: 0.9 },
      review: ["terms"],
      path: null,
    });
    const [row] = await query<{
      data: string;
      confidence: string;
      review: string;
    }>(
      `select jsonb_typeof(data) as data, jsonb_typeof(confidence) as confidence,
        jsonb_typeof(review) as review from documents`,
    );
    expect(row).toEqual({
      data: "object",
      confidence: "object",
      review: "array",
    });

    await deleteRequest(request.id);
    expect(await listDocuments(request.id)).toEqual([]);
    expect(await listDocuments("not-a-uuid")).toEqual([]);
  });
});

describe("toReview", () => {
  it("adds an invoice's flagged total to the fields to check, once", () => {
    const over = { ...INVOICE, currency: "USD", total: 7200 };

    expect(toReview("invoice", over, ["terms"])).toEqual(["terms", "total"]);
    expect(toReview("invoice", over, ["total"])).toEqual(["total"]);
    expect(toReview("invoice", { ...over, total: 1200 }, [])).toEqual([]);
    expect(toReview("email", { total: 9000 }, [])).toEqual([]);
  });
});

describe("saveDocument", () => {
  it("keeps the document's sender as a contact", async () => {
    await query("delete from contacts");
    const request = await createRequest({
      title: "Doc",
      details: "Doc",
      team: "finance",
    });
    await saveDocument({
      requestId: request.id,
      type: "invoice",
      name: "a.pdf",
      data: INVOICE,
      confidence: {},
      review: [],
      path: null,
    });

    expect(await findContacts("Acme")).toEqual([
      expect.objectContaining({
        source: "document",
        name: "Acme Supplies Co.",
        company: "Acme Supplies Co.",
      }),
    ]);
  });
});

describe("submitDocument", () => {
  const form = (content = "%PDF-1.7") => {
    const data = new FormData();
    const type = "application/pdf";
    data.set("document", new File([content], "acme.pdf", { type }));
    return data;
  };

  it("refuses an empty file or another type before any model call", async () => {
    const { mock, calls } = scripted();
    model.current = mock;
    expect(await submitDocument({}, new FormData())).toEqual({
      error: "Choose a document to file.",
    });
    expect(await submitDocument({}, form("<p>Hello</p>"))).toEqual({
      error: "acme.pdf isn't a PDF, PNG, JPEG, WebP, or Word file.",
    });
    expect(calls).toHaveLength(0);
  });

  it("refuses past the hourly limit", async () => {
    const { mock, calls } = scripted();
    model.current = mock;
    const hour = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000);
    await query(
      "insert into rate_limits (key, window_start, count) values ($1, $2, $3)",
      [`user:${TESTER.id}`, hour.toISOString(), RATE_LIMIT_PER_HOUR],
    );
    expect((await submitDocument({}, form())).error).toMatch(/too many/i);
    expect(calls).toHaveLength(0);
  });

  it("files the document and goes to its request", async () => {
    const { mock } = scripted(
      { kind: "invoice" },
      { data: INVOICE, confidence: scores(INVOICE) },
    );
    model.current = mock;

    const redirect = await submitDocument({}, form()).catch(
      (error: { digest?: string }) => error.digest,
    );

    const [filed] = await query<{ id: string }>("select id from requests");
    expect(redirect).toContain(`/requests/${filed.id}`);
    expect(await listDocuments(filed.id)).toHaveLength(1);
    expect(await query("select data from events")).toContainEqual({
      data: expect.objectContaining({
        requestId: filed.id,
        channel: "document",
        team: "finance",
      }),
    });
  });
});
