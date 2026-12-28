import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Tickets } from "@/app/admin/tickets/_components/tickets";
import { query } from "@/lib/db";
import { fromIssue, upsertTicket } from "@/lib/unified";

vi.mock("@/lib/auth", async () =>
  (await import("@/lib/fixtures/signed-in")).signedIn(),
);

beforeEach(async () => {
  await query("delete from tickets");
  await query("delete from syncs");
});

describe("Tickets", () => {
  it("says the copy was never pulled when it's empty", async () => {
    const html = renderToStaticMarkup(await Tickets());

    expect(html).toContain("Never pulled.");
    expect(html).toContain("No tickets in the copy.");
  });

  it("shows each ticket with its state, assignee, labels and link, and the last pull", async () => {
    await query(
      `insert into tickets
         (id, source, key, title, body, state, assignee, labels, link, updated_at)
       values ('github#acme/t#3', 'github', 'acme/t#3', 'Invoice paid twice', '', 'closed', 'dana',
               '["finance"]', 'https://github.com/acme/t/issues/3', '2026-12-22T16:39:00Z')`,
    );
    await query(
      `insert into syncs (source, pulled_at, since, count)
       values ('github', '2026-12-22T17:00:00Z', '2026-12-22T16:00:00Z', 1)`,
    );

    const html = renderToStaticMarkup(await Tickets());

    expect(html).toContain(
      "Last pulled 22 Dec 2026, 17:00 UTC: 1 changed since 22 Dec 2026, 16:00 UTC.",
    );
    expect(html).toContain('href="https://github.com/acme/t/issues/3"');
    expect(html).toContain(">#3 Invoice paid twice<");
    expect(html).toContain(">closed<");
    expect(html).toContain(">dana<");
    expect(html).toContain(">finance<");
    expect(html).toContain(">22 Dec 2026, 16:39<");
  });

  it("shows a ticket's team and the rule that set it", async () => {
    await upsertTicket(
      fromIssue(
        {
          number: 4,
          title: "Warehouse aisle 4 lights out",
          state: "OPEN",
          updated_at: "2026-12-22T16:39:00Z",
        },
        "acme/t",
      ),
    );

    const html = renderToStaticMarkup(await Tickets());

    expect(html).toContain(">operations<");
    expect(html).toContain(">route-operations<");
  });
});
