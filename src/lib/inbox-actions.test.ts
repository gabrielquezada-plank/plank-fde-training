import { beforeEach, describe, expect, it, vi } from "vitest";

import { inngest } from "@/inngest/client";
import { query } from "@/lib/db";
import { getItem, listInbox, receive, updateItem } from "@/lib/inbox";
import { review, runReminders, uploadDocuments } from "@/lib/inbox-actions";

vi.mock("@/lib/auth", async () =>
  (await import("@/lib/fixtures/signed-in")).signedIn(),
);

vi.mock("next/cache", async (original) => ({
  ...(await original<typeof import("next/cache")>()),
  refresh: vi.fn(),
}));
vi.mock("@/lib/visitor", async (original) => ({
  ...(await original<typeof import("@/lib/visitor")>()),
  visitorId: async () => "visitor-1",
}));

const send = vi.spyOn(inngest, "send");

beforeEach(async () => {
  send.mockReset();
  send.mockResolvedValue({ ids: [] } as never);
  await query("delete from inbox");
  await query("delete from rate_limits");
});

const pdf = (name: string) =>
  new File([new TextEncoder().encode("%PDF-1.7")], name, {
    type: "application/pdf",
  });

const form = (...files: File[]) => {
  const data = new FormData();
  for (const file of files) data.append("documents", file);
  return data;
};

/** The events of the first send, as the engine would receive them. */
const sentEvents = () =>
  (send.mock.calls[0]?.[0] ?? []) as { name: string; data: unknown }[];

describe("uploadDocuments", () => {
  it("keeps each file and starts all their runs with one send", async () => {
    const names = ["a.pdf", "b.pdf", "c.pdf", "d.pdf"];

    const state = await uploadDocuments({}, form(...names.map(pdf)));

    expect(state).toEqual({});
    const items = await listInbox();
    expect(items.map(({ name }) => name).sort()).toEqual(names);
    expect(items.every(({ status }) => status === "received")).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    expect(sentEvents()).toEqual(
      expect.arrayContaining(
        items.map(({ id }) =>
          expect.objectContaining({
            name: "document/received",
            data: { id, uploader: "visitor-1" },
          }),
        ),
      ),
    );
    expect(sentEvents()).toHaveLength(4);
  });

  it("marks the rows failed when the engine doesn't confirm the events", async () => {
    send.mockRejectedValue(new Error("connect ECONNREFUSED 127.0.0.1:8288"));

    const state = await uploadDocuments({}, form(pdf("a.pdf"), pdf("b.pdf")));

    expect(state.error).toMatch(/workflow engine/);
    // The engine may have taken them, so each run would still find its row.
    const items = await listInbox();
    expect(items).toHaveLength(2);
    for (const item of items) {
      expect(item).toMatchObject({
        status: "failed",
        error: expect.stringMatching(/didn't confirm/),
      });
    }
  });

  it("refuses a file WorkBot can't read before keeping any", async () => {
    const text = new File(["hello"], "notes.txt", { type: "text/plain" });

    const state = await uploadDocuments({}, form(pdf("a.pdf"), text));

    expect(state.error).toMatch(/notes\.txt/);
    expect(await listInbox()).toEqual([]);
    expect(send).not.toHaveBeenCalled();
  });

  it("keeps the type the bytes show, not the one the name claims", async () => {
    const renamed = new File(["%PDF-1.7"], "invoice.png", {
      type: "image/png",
    });

    expect(await uploadDocuments({}, form(renamed))).toEqual({});

    expect((await listInbox())[0].mediaType).toBe("application/pdf");
  });

  it("refuses text named .pdf, with no hit on the rate limit", async () => {
    const renamed = new File(["just some text"], "invoice.pdf", {
      type: "application/pdf",
    });

    const state = await uploadDocuments({}, form(pdf("a.pdf"), renamed));

    expect(state.error).toBe(
      "invoice.pdf isn't a PDF, PNG, JPEG, WebP, or Word file.",
    );
    expect(await query("select * from rate_limits")).toEqual([]);
    expect(await listInbox()).toEqual([]);
    expect(send).not.toHaveBeenCalled();
  });

  it("refuses more than 10 files and an empty upload", async () => {
    const many = Array.from({ length: 11 }, (_, i) => pdf(`${i}.pdf`));
    expect((await uploadDocuments({}, form(...many))).error).toMatch(/10/);
    expect((await uploadDocuments({}, form())).error).toMatch(/Choose/);
    expect(send).not.toHaveBeenCalled();
  });
});

describe("review", () => {
  async function awaiting() {
    const item = await receive({
      name: "pallets.png",
      mediaType: "image/png",
      bytes: new Uint8Array([137, 80, 78, 71]),
      uploader: "visitor-1",
    });
    await updateItem(item.id, { status: "awaiting_review" });
    return item;
  }

  it("sends the reviewer's decision for a document that waits", async () => {
    const item = await awaiting();

    expect(await review(item.id, "approve")).toEqual({});
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "document/reviewed",
        data: { id: item.id, decision: "approve" },
      }),
    );
  });

  it("checks the id and the decision before sending anything", async () => {
    const item = await awaiting();
    expect((await review("not-an-id", "approve")).error).toBeDefined();
    expect((await review(item.id, "maybe")).error).toBeDefined();
    expect(send).not.toHaveBeenCalled();
  });

  it("refuses a document that isn't waiting for a review", async () => {
    const item = await awaiting();
    await updateItem(item.id, { status: "stored" });
    expect((await review(item.id, "reject")).error).toMatch(/isn't waiting/);
    expect(send).not.toHaveBeenCalled();
    expect((await getItem(item.id))?.status).toBe("stored");
  });
});

describe("runReminders", () => {
  it("sends reminders/requested", async () => {
    expect(await runReminders()).toEqual({});
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ name: "reminders/requested" }),
    );
  });
});
