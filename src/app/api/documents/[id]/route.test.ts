import { InngestTestEngine } from "@inngest/test";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { query } from "@/lib/db";
import { GET } from "@/app/api/documents/[id]/route";
import { GetResponse, NotFound } from "@/app/api/documents/[id]/types";
import { POST } from "@/app/api/documents/route";
import { PostResponse } from "@/app/api/documents/types";
import { inngest } from "@/inngest/client";
import { documentApproval } from "@/inngest/document-approval";
import { fileOf, updateItem } from "@/lib/inbox";
import { fetchPage } from "@/lib/tools/web";

vi.mock("@/lib/auth", async () =>
  (await import("@/lib/fixtures/signed-in")).signedIn(),
);
const model = vi.hoisted(() => ({ current: undefined as unknown }));
vi.mock("@/lib/routing", async (original) => ({
  ...(await original<typeof import("@/lib/routing")>()),
  modelFor: () => model.current,
}));
vi.mock("@/lib/tools/web", async (original) => ({
  ...(await original<typeof import("@/lib/tools/web")>()),
  fetchPage: vi.fn(),
}));

const EMAIL = {
  from: "Priya Shah <priya@northwind.example>",
  to: ["orders@acme-supplies.example"],
  subject: "Order 5521 arrived damaged",
  intent: "complaint",
  actions: ["Send 3 replacements"],
  urgency: "high",
};

/** A model that reads the email above, unsure of the given fields. */
function reading(...unsure: string[]) {
  const prompts: string[] = [];
  const replies = [
    { kind: "email" },
    {
      data: EMAIL,
      confidence: Object.keys(EMAIL).map((field) => ({
        field,
        score: unsure.includes(field) ? 0.4 : 0.9,
      })),
    },
  ];
  model.current = new MockLanguageModelV4({
    doGenerate: async ({ prompt }) => {
      prompts.push(JSON.stringify(prompt));
      return {
        content: [
          { type: "text", text: JSON.stringify(replies[prompts.length - 1]) },
        ],
        finishReason: { unified: "stop", raw: undefined },
        usage: {
          inputTokens: {
            total: 5,
            noCache: 5,
            cacheRead: undefined,
            cacheWrite: undefined,
          },
          outputTokens: { total: 5, text: 5, reasoning: undefined },
        },
        warnings: [],
      };
    },
  });
  return prompts;
}

/** Sends a document, and returns its 202 and the event that starts its run. */
async function sent(document: { text: string } | { url: string }) {
  const response = await POST(
    new Request("http://localhost/api/documents", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(document),
    }),
  );
  const body = PostResponse.parse(await response.json());
  const [[event]] = send.mock.calls.at(-1) as unknown as [[unknown]];
  return { ...body, events: [event] as never };
}

const follow = (id: string) =>
  GET(new Request(`http://localhost/api/documents/${id}`), {
    params: Promise.resolve({ id }),
  });
const stateOf = async (id: string) =>
  GetResponse.parse(await (await follow(id)).json());

const send = vi.spyOn(inngest, "send");

beforeEach(() => {
  send.mockReset();
  send.mockResolvedValue({ ids: [] } as never);
});

describe("GET /api/documents/[id]", () => {
  it("follows a document from received to the request it filed", async () => {
    reading();
    const { id, events } = await sent({ text: "From: Priya Shah ..." });

    const before = await follow(id);
    expect(before.status).toBe(200);
    expect(before.headers.get("retry-after")).toBe("2");
    expect(GetResponse.parse(await before.json())).toEqual({
      id,
      name: "Pasted text",
      status: "received",
      kind: null,
      error: null,
      review: [],
      request: null,
      document: null,
    });

    await new InngestTestEngine({
      function: documentApproval,
      events,
    }).execute();

    const after = await follow(id);
    expect(after.headers.get("retry-after")).toBeNull();
    const body = GetResponse.parse(await after.json());
    expect(body).toMatchObject({
      status: "stored",
      kind: "email",
      error: null,
    });
    expect(body.request).toMatchObject({
      title: "Complaint: Order 5521 arrived damaged",
      team: "support",
      priority: "high",
    });
    expect(body.document).toMatchObject({
      requestId: body.request!.id,
      type: "email",
      name: "Pasted text",
    });
    expect(await query("select topic, version, data from events")).toEqual([
      {
        topic: "request.created",
        version: 1,
        data: {
          requestId: body.request!.id,
          team: "support",
          priority: "high",
          channel: "document",
          visitor: null,
        },
      },
    ]);
  });

  it("says which fields wait for a reviewer, and files nothing yet", async () => {
    reading("urgency");
    const { id, events } = await sent({ text: "From: Priya Shah ..." });
    await new InngestTestEngine({
      function: documentApproval,
      events,
    }).executeStep("review");

    expect((await follow(id)).headers.get("retry-after")).toBe("60");
    expect(await stateOf(id)).toMatchObject({
      status: "awaiting_review",
      review: ["urgency"],
      request: null,
    });
  });

  it("reads a page once, and both model calls see the same text", async () => {
    const prompts = reading();
    vi.mocked(fetchPage)
      .mockResolvedValueOnce({
        url: "https://93.184.215.14/mail",
        html: "<title>Mail</title><p>Order 5521 arrived damaged</p>",
      })
      .mockRejectedValue(new Error("Fetched twice."));
    const { id, events } = await sent({ url: "https://93.184.215.14/mail" });

    await new InngestTestEngine({
      function: documentApproval,
      events,
    }).execute();

    expect(await stateOf(id)).toMatchObject({ status: "stored" });
    expect(prompts).toHaveLength(2);
    for (const prompt of prompts) {
      expect(prompt).toContain("Order 5521 arrived damaged");
    }
    expect(await fileOf(id)).toMatchObject({ mediaType: "text/plain" });
  });

  it("gives the reason when the reading failed", async () => {
    const { id } = await sent({ text: "Something" });
    await updateItem(id, { status: "failed", error: "It answered 404." });
    const response = await follow(id);
    expect(response.headers.get("retry-after")).toBeNull();
    expect(GetResponse.parse(await response.json())).toMatchObject({
      status: "failed",
      error: "It answered 404.",
      request: null,
    });
  });

  it("answers 404 for an unknown id, and for one that isn't an id", async () => {
    for (const id of [crypto.randomUUID(), "nope"]) {
      const response = await follow(id);
      expect(response.status).toBe(404);
      NotFound.parse(await response.json());
    }
  });
});
