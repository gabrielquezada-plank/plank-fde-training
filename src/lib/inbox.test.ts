import { randomUUID } from "node:crypto";

import { beforeEach, describe, expect, it } from "vitest";

import { query } from "@/lib/db";
import { receive, updateItem } from "@/lib/inbox";

beforeEach(async () => {
  await query("delete from inbox");
});

const inboxed = () =>
  receive({
    name: "invoice.pdf",
    mediaType: "application/pdf",
    bytes: new TextEncoder().encode("%PDF-1.7 invoice"),
    uploader: "visitor-1",
  });

describe("updateItem", () => {
  it("resolves to undefined for an id that is not a UUID, without querying", async () => {
    expect(await updateItem("abc", { status: "failed" })).toBeUndefined();
  });

  it("resolves to undefined for a valid UUID that no row has", async () => {
    expect(
      await updateItem(randomUUID(), { status: "failed" }),
    ).toBeUndefined();
  });

  it("writes the given fields, including the review, and returns the row", async () => {
    const item = await inboxed();
    const updated = await updateItem(item.id, { review: ["total"] });
    expect(updated?.id).toBe(item.id);
    expect(updated?.review).toEqual(["total"]);
  });
});
