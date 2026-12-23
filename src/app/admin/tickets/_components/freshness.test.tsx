import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";

import { Freshness, lag } from "@/app/admin/tickets/_components/freshness";
import { query } from "@/lib/db";

beforeEach(async () => {
  await query("delete from tickets");
  await query("delete from contacts");
  await query("delete from sync_log");
});

describe("Freshness", () => {
  it("shows dashes and zeros on an empty copy", async () => {
    const html = renderToStaticMarkup(await Freshness());

    expect(html).toContain("0 tickets");
    expect(html).toContain("— by webhook");
    expect(html).toContain("0 missed, 0 gone");
  });

  it("reports the median lag by path and what the last day's reconciliation found", async () => {
    await query(
      `insert into sync_log (path, ticket_id, lag_seconds) values
         ('webhook', 'a', 1), ('webhook', 'b', 2), ('webhook', 'c', 3),
         ('pull', 'a', 70), ('pull', 'b', 90),
         ('missed', 'd', null), ('gone', 'e', null)`,
    );
    // A week-old landing and a reconciliation 2 days ago count for nothing.
    await query(
      `insert into sync_log (path, ticket_id, lag_seconds, at) values
         ('webhook', 'f', 9000, now() - interval '8 days'),
         ('missed', 'g', null, now() - interval '2 days')`,
    );

    const html = renderToStaticMarkup(await Freshness());

    expect(html).toContain("2 s by webhook");
    expect(html).toContain("80 s by pull");
    expect(html).toContain("3 deliveries, 2 pulled changes");
    expect(html).toContain("1 missed, 1 gone");
  });

  it("writes a lag in the unit people read", () => {
    expect([lag(null), lag(2), lag(80), lag(840), lag(10_800)]).toEqual([
      "—",
      "2 s",
      "80 s",
      "14 min",
      "3 h",
    ]);
  });
});
