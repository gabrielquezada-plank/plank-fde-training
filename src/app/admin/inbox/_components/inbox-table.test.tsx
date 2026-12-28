import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { InboxTable, timeOf } from "@/app/admin/inbox/_components/inbox-table";
import { Outbox } from "@/app/admin/inbox/_components/outbox";
import { query } from "@/lib/db";
import { receive, updateItem } from "@/lib/inbox";
import { notify } from "@/lib/notify";
import { createRequest } from "@/lib/requests";

vi.mock("@/lib/auth", async () =>
  (await import("@/lib/fixtures/signed-in")).signedIn(),
);

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }) }));

beforeEach(async () => {
  await query("delete from inbox");
  await query("delete from notifications");
});

const inboxed = (name: string) =>
  receive({
    name,
    mediaType: "application/pdf",
    bytes: new Uint8Array([37, 80, 68, 70]),
    uploader: "visitor-1",
  });

describe("InboxTable", () => {
  it("says the inbox is empty", async () => {
    expect(renderToStaticMarkup(await InboxTable())).toContain(
      "No documents yet. Upload a batch to start.",
    );
  });

  it("links filed documents and puts Approve and Reject on waiting ones", async () => {
    const request = await createRequest({
      title: "Pay Northgate Facilities Services Ltd invoice NF-88213",
      details: "Facilities services for September.",
      team: "finance",
      priority: "normal",
    });
    const filed = await inboxed("northgate-NF-88213.pdf");
    await updateItem(filed.id, {
      status: "stored",
      kind: "invoice",
      requestId: request.id,
    });
    const waiting = await inboxed("pallets-2026-09.png");
    await updateItem(waiting.id, {
      status: "awaiting_review",
      kind: "invoice",
      review: ["number", "issued", "currency"],
    });
    const failed = await inboxed("blank.pdf");
    const row = await updateItem(failed.id, {
      status: "failed",
      error: "The model was unavailable.",
    });

    const html = renderToStaticMarkup(await InboxTable());

    for (const header of ["Document", "Kind", "Status", "To check"]) {
      expect(html).toContain(`>${header}</th>`);
    }
    expect(html).toMatch(
      new RegExp(`href="/requests/${request.id}"[^>]*>northgate-NF-88213.pdf<`),
    );
    expect(html).toContain(">Filed<");
    expect(html).toContain("Needs review");
    expect(html).toContain('aria-label="Approve pallets-2026-09.png"');
    expect(html).toContain('aria-label="Reject pallets-2026-09.png"');
    expect(html).toContain("number, issued, currency");
    expect(html).not.toMatch(/href="[^"]*"[^>]*>pallets-2026-09.png</);
    expect(html).toContain(">Failed<");
    expect(html).toContain("The model was unavailable.");
    expect(html).toContain(`>${timeOf(row!.updatedAt)}</time>`);
  });
});

describe("Outbox", () => {
  it("lists each message with its recipient and its link", async () => {
    await notify(
      "reviewers",
      "pallets-2026-09.png: check number",
      "/admin/inbox",
    );
    await notify("finance", '"Pay Northgate" has been open over a week.');
    await notify("visitor-1", "invoice-4.pdf is filed.", "/requests/abc");

    const html = renderToStaticMarkup(await Outbox());

    expect(html).toContain(">Reviewers<");
    expect(html).toContain(">Finance<");
    expect(html).toContain(">Uploader<");
    expect(html).toMatch(
      /href="\/admin\/inbox"[^>]*>pallets-2026-09.png: check number</,
    );
    expect(html).toMatch(/<span>&quot;Pay Northgate&quot; has been open/);
  });

  it("says nothing was sent yet", async () => {
    expect(renderToStaticMarkup(await Outbox())).toContain("Nothing sent yet.");
  });
});
