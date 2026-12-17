import { describe, expect, it } from "vitest";

import { receive, updateItem } from "@/lib/inbox";

const UPLOADER = "visitor-1";

/** A document in the inbox, with a name of its own. */
function inboxed() {
  return receive({
    name: `inbox-${crypto.randomUUID().slice(0, 8)}.pdf`,
    mediaType: "application/pdf",
    bytes: new TextEncoder().encode("%PDF-1.7 inbox"),
    uploader: UPLOADER,
  });
}

describe("updateItem", () => {
  it("refuses an id that is not a UUID, without a query", async () => {
    expect(await updateItem("abc", { status: "failed" })).toBeUndefined();
  });

  it("resolves to undefined for a valid UUID that no row has", async () => {
    expect(
      await updateItem(crypto.randomUUID(), { status: "failed" }),
    ).toBeUndefined();
  });

  it("writes the fields given, jsonb included, and returns the parsed row", async () => {
    const { id } = await inboxed();
    const updated = await updateItem(id, { review: ["total"] });
    expect(updated?.review).toEqual(["total"]);
  });
});
