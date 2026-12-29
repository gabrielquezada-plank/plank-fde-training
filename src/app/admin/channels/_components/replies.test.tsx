import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ReplyTable } from "@/app/admin/channels/_components/replies";

describe("ReplyTable", () => {
  it("shows what happened to a reply, and only the end of its number", () => {
    const markup = renderToStaticMarkup(
      <ReplyTable
        replies={[
          {
            id: crypto.randomUUID(),
            channel: "sms",
            address: "+15105550142",
            person: "sms:+15105550142",
            body: "Yes.",
            status: "failed",
            sid: null,
            error: "no Twilio account is configured",
            createdAt: new Date(),
          },
        ]}
      />,
    );
    expect(markup).toContain("Failed");
    expect(markup).toContain("no Twilio account is configured");
    expect(markup).toContain("…0142");
    expect(markup).not.toContain("5105550142");
  });
});
