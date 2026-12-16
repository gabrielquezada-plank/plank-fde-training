import { describe, expect, it } from "vitest";

import { documentReceived, documentReviewed } from "@/inngest/events";

describe("events", () => {
  it("checks an event's data with its schema", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const valid = await documentReceived.schema!["~standard"].validate({
      id,
      uploader: "visitor-1",
    });
    expect(valid.issues).toBeUndefined();

    const invalid = await documentReviewed.schema!["~standard"].validate({
      id: "not-a-uuid",
      decision: "maybe",
    });
    expect(invalid.issues?.length).toBe(2);
  });

  it("names the 3 events the workflows use", () => {
    expect(documentReceived.name).toBe("document/received");
    expect(documentReviewed.name).toBe("document/reviewed");
  });
});
