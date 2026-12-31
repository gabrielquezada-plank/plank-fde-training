import { InngestTestEngine, mockCtx } from "@inngest/test";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it, vi } from "vitest";

import {
  attach,
  corrected,
  documentApproval,
} from "@/inngest/document-approval";
import type { Invoice } from "@/lib/document-model";
import { listDocuments } from "@/lib/documents";
import { WORD } from "@/lib/files";
import { AGREEMENT, docxFrom } from "@/lib/fixtures/docx";
import { query } from "@/lib/db";
import {
  getItem,
  markFailed,
  receive,
  updateItem,
  waitingSince,
} from "@/lib/inbox";
import { listNotifications } from "@/lib/notify";
import { createRequest, getRequest } from "@/lib/requests";

const model = vi.hoisted(() => ({ current: undefined as unknown }));
vi.mock("@/lib/routing", async (original) => ({
  ...(await original<typeof import("@/lib/routing")>()),
  modelFor: () => model.current,
}));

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
const FIELDS = Object.keys(INVOICE);
const SURE = Object.fromEntries(FIELDS.map((field) => [field, 0.95]));

const UPLOADER = "visitor-1";

/** A document in the inbox, with a name of its own to find its messages. */
async function inboxed() {
  return receive({
    name: `invoice-${crypto.randomUUID().slice(0, 8)}.pdf`,
    mediaType: "application/pdf",
    bytes: new TextEncoder().encode("%PDF-1.7 invoice"),
    uploader: UPLOADER,
  });
}

/** A model that gives each reply in turn, and the prompts it was sent. */
function scripted(replies: unknown[]) {
  const prompts: unknown[] = [];
  model.current = new MockLanguageModelV4({
    doGenerate: async ({ prompt }) => {
      prompts.push(prompt);
      return {
        content: [
          { type: "text", text: JSON.stringify(replies[prompts.length - 1]) },
        ],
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
  return prompts;
}

const received = (id: string) => [
  { name: "document/received", data: { id, uploader: UPLOADER } },
];

/** The model's 2 steps, mocked by id: an invoice with the given doubts. */
const modelSteps = (review: string[]) => [
  { id: "classify", handler: () => "invoice" },
  {
    id: "extract",
    handler: () => ({
      data: INVOICE,
      confidence: {
        ...SURE,
        ...Object.fromEntries(review.map((f) => [f, 0.4])),
      },
      review,
    }),
  },
];

/**
 * An engine whose waitForEvent answers at once with the reviewer's event, or
 * null for a timeout. In @inngest/test 1.0.0 a waitForEvent mocked by id
 * fails the engine's event validation before its value is awaited, so this
 * replaces the step tool, keeping the other tools' spies.
 */
const answering = (answer: unknown) =>
  new InngestTestEngine({
    function: documentApproval,
    transformCtx: (raw) => {
      const ctx = mockCtx(raw);
      ctx.step.waitForEvent = vi.fn(async () => answer) as never;
      return ctx;
    },
  });

const reviewed = (
  id: string,
  decision: "approve" | "reject",
  corrections?: Record<string, unknown>,
) => ({
  name: "document/reviewed",
  id: "review-event",
  ts: Date.now(),
  data: { id, decision, corrections },
});

const messagesAbout = async (name: string) =>
  (await listNotifications(500)).filter(({ message }) =>
    message.startsWith(name),
  );

describe("document-approval", () => {
  it("files a confident extraction and tells the uploader", async () => {
    const item = await inboxed();
    const t = new InngestTestEngine({ function: documentApproval });

    const { result, ctx } = await t.execute({
      events: received(item.id) as never,
      steps: modelSteps([]),
    });

    const row = await getItem(item.id);
    expect(row).toMatchObject({ status: "stored", kind: "invoice" });
    expect(result).toEqual({ status: "stored", requestId: row?.requestId });
    expect(ctx.step.waitForEvent).not.toHaveBeenCalled();

    const request = await getRequest(row!.requestId!);
    expect(request).toMatchObject({
      team: "finance",
      title: "Pay Acme Supplies Co. invoice INV-4471, USD 1,551.35",
    });
    const [document] = await listDocuments(request!.id);
    expect(document).toMatchObject({ type: "invoice", name: item.name });
    expect(document.data).toEqual(INVOICE);

    expect(await messagesAbout(item.name)).toEqual([
      expect.objectContaining({
        recipient: UPLOADER,
        message: `${item.name} is filed as "${request!.title}" for finance.`,
        link: `/requests/${request!.id}`,
      }),
    ]);
  });

  it("pauses a doubtful one for a reviewer, then files the corrections", async () => {
    const item = await inboxed();

    // Up to the review: the run waits for the reviewer's event.
    const paused = new InngestTestEngine({ function: documentApproval });
    const { ctx } = await paused.executeStep("review", {
      events: received(item.id) as never,
      steps: modelSteps(["number", "due"]),
    });
    expect(ctx.step.waitForEvent).toHaveBeenCalledWith(
      "review",
      expect.objectContaining({ match: "data.id", timeout: "3d" }),
    );
    expect(await getItem(item.id)).toMatchObject({
      status: "awaiting_review",
      review: ["number", "due"],
    });
    expect(await messagesAbout(item.name)).toEqual([
      expect.objectContaining({
        recipient: "reviewers",
        message: `${item.name}: check number, due`,
        link: "/admin/inbox",
      }),
    ]);

    // The reviewer approves with a corrected number.
    const { result } = await answering(
      reviewed(item.id, "approve", { number: "INV-4472" }),
    ).execute({
      events: received(item.id) as never,
      steps: modelSteps(["number", "due"]),
    });

    const row = await getItem(item.id);
    expect(result).toEqual({ status: "stored", requestId: row?.requestId });
    expect(row).toMatchObject({ status: "stored", review: [] });
    expect(row?.data).toMatchObject({ number: "INV-4472" });
    const request = await getRequest(row!.requestId!);
    expect(request?.title).toBe(
      "Pay Acme Supplies Co. invoice INV-4472, USD 1,551.35",
    );
    const [document] = await listDocuments(request!.id);
    expect(document.review).toEqual([]);
  });

  it.each([
    ["a rejection", "rejected", (id: string) => reviewed(id, "reject")],
    ["a timeout", "expired", () => null],
  ] as const)("ends on %s without a request", async (_, status, answer) => {
    const item = await inboxed();

    const { result, ctx } = await answering(answer(item.id)).execute({
      events: received(item.id) as never,
      steps: modelSteps(["total"]),
    });

    expect(result).toEqual({ status });
    expect(await getItem(item.id)).toMatchObject({ status, requestId: null });
    expect(ctx.step.run).not.toHaveBeenCalledWith("file", expect.anything());
    const messages = await messagesAbout(item.name);
    // Both notices can share a timestamp, so their order isn't checked.
    expect(messages.map(({ recipient }) => recipient).sort()).toEqual(
      ["reviewers", UPLOADER].sort(),
    );
  });

  it("runs the real classify and extract steps and writes what they found", async () => {
    const item = await inboxed();
    const replies = [
      { kind: "invoice" },
      {
        data: INVOICE,
        confidence: FIELDS.map((field) => ({ field, score: 0.9 })),
      },
    ];
    const prompts = scripted(replies);

    const t = new InngestTestEngine({ function: documentApproval });
    const { result } = await t.execute({ events: received(item.id) as never });

    // 2 model calls, each sent the PDF from the inbox.
    expect(prompts).toHaveLength(2);
    for (const prompt of prompts) {
      expect(JSON.stringify(prompt)).toContain('"mediaType":"application/pdf"');
    }
    const row = await getItem(item.id);
    expect(result).toEqual({ status: "stored", requestId: row?.requestId });
    expect(row).toMatchObject({
      status: "stored",
      kind: "invoice",
      review: [],
      confidence: Object.fromEntries(FIELDS.map((field) => [field, 0.9])),
    });
    expect(row?.data).toEqual(INVOICE);
    // Those bytes hold no readable text, so the file itself was sent.
    const [document] = await listDocuments(row!.requestId!);
    expect(document.path).toBe("file");
  });

  it("reads a Word contract from the inbox, with its changes", async () => {
    const item = await receive({
      name: "routewise.docx",
      mediaType: WORD,
      bytes: docxFrom(AGREEMENT, "Dana"),
      uploader: UPLOADER,
    });
    const contract = {
      title: "Vehicle Tracking Subscription Agreement",
      parties: [],
      effective: null,
      ends: null,
      renewal: null,
      obligations: [],
      termination: { notice: "30 days", causes: [] },
      law: "California",
      changes: [],
    };
    const prompts = scripted([
      { kind: "contract" },
      {
        data: contract,
        confidence: Object.keys(contract).map((field) => ({
          field,
          score: 0.9,
        })),
      },
    ]);

    const t = new InngestTestEngine({ function: documentApproval });
    await t.execute({ events: received(item.id) as never });

    expect(JSON.stringify(prompts[1])).toContain("[-Delaware-]");
    const row = await getItem(item.id);
    expect(row).toMatchObject({ status: "stored", kind: "contract" });
    const [document] = await listDocuments(row!.requestId!);
    expect(document.path).toBe("text");
    expect(document.data.changes).toContainEqual({
      type: "deleted",
      text: "Delaware",
    });
  });

  it("ends without retries when the document isn't in the inbox", async () => {
    const t = new InngestTestEngine({ function: documentApproval });
    const { error } = await t.execute({
      events: received(crypto.randomUUID()) as never,
    });
    expect(error).toMatchObject({
      name: "NonRetriableError",
      message: expect.stringContaining("No document"),
    });
  });
});

describe("corrected", () => {
  it("merges a reviewer's corrections into the record", () => {
    expect(corrected("invoice", { ...INVOICE }, { total: 1600 })).toEqual({
      ...INVOICE,
      total: 1600,
    });
  });

  it("refuses corrections that don't fit the kind's schema", () => {
    expect(() =>
      corrected("invoice", { ...INVOICE }, { total: "a lot" }),
    ).toThrow(/total/);
  });
});

describe("attach", () => {
  it("attaches the record once when the step runs again", async () => {
    const item = await inboxed();
    const request = await createRequest({
      title: "Pay Acme Supplies Co. invoice INV-4471",
      details: "Steel shelving and delivery, net 30.",
      team: "finance",
      priority: "normal",
    });
    const document = {
      requestId: request.id,
      type: "invoice" as const,
      name: item.name,
      data: INVOICE,
      confidence: SURE,
      review: [],
      path: "file" as const,
    };

    await attach(item.id, document);
    await attach(item.id, document);

    const attached = await listDocuments(request.id);
    expect(attached).toHaveLength(1);
    expect(attached[0].path).toBe("file");
    expect(await getItem(item.id)).toMatchObject({
      status: "stored",
      requestId: request.id,
    });
  });
});

describe("markFailed", () => {
  it("marks a document failed with the error", async () => {
    const item = await inboxed();
    await markFailed(item.id, "The model was unavailable.");
    expect(await getItem(item.id)).toMatchObject({
      status: "failed",
      error: "The model was unavailable.",
    });
  });

  it("leaves a filed document stored when a later step fails", async () => {
    const item = await inboxed();
    await updateItem(item.id, { status: "stored" });
    await markFailed(item.id, "The notice couldn't be written.");
    expect(await getItem(item.id)).toMatchObject({
      status: "stored",
      error: null,
    });
  });
});

describe("waitingSince", () => {
  it("finds reviews that have waited longer than the hours given", async () => {
    const item = await inboxed();
    await updateItem(item.id, { status: "awaiting_review" });
    await query(
      `update inbox set updated_at = now() - interval '2 hours' where id = $1`,
      [item.id],
    );
    const ids = async (hours: number) =>
      (await waitingSince(hours)).map(({ id }) => id);
    expect(await ids(1.5)).toContain(item.id);
    expect(await ids(24)).not.toContain(item.id);
  });
});
