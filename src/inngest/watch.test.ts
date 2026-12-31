import { InngestTestEngine } from "@inngest/test";
import { beforeEach, describe, expect, it } from "vitest";

import { alertsOf, watch } from "@/inngest/watch";
import { query } from "@/lib/db";
import { listNotifications } from "@/lib/notify";
import { recordTrace } from "@/lib/tracing";

beforeEach(async () => {
  await query("delete from traces");
  await query("delete from notifications");
  await query("delete from dead_letters");
  await query("delete from inbox");
  await query("delete from events");
  await query("delete from event_offsets");
});

/** One traced call, made the given hours ago. */
async function call({ ok = true, dollars = 0.01, hoursAgo = 0 } = {}) {
  await recordTrace({
    caller: "visitor-1",
    name: "chat",
    model: "claude-haiku-5-5",
    input: 1000,
    output: 100,
    cached: 0,
    dollars,
    ms: 500,
    ok,
    error: ok ? undefined : "Overloaded",
  });
  if (hoursAgo) {
    await query(
      `update traces set created_at = now() - make_interval(hours => $1)
       where seq = (select max(seq) from traces)`,
      [hoursAgo],
    );
  }
}

const run = () =>
  new InngestTestEngine({ function: watch }).execute({
    events: [{ name: "watch/requested", data: { by: "test" } }] as never,
  });

describe("watch", () => {
  it("raises 2 alerts from 11 traces: failures over 10% and spend over the budget", async () => {
    // 11 calls in the last hour, 2 failed (18%), $0.50 each: $5.50 in a day.
    for (let i = 0; i < 11; i++) await call({ ok: i >= 2, dollars: 0.5 });

    const { result, ctx } = await run();

    expect(result).toEqual({ alerts: 2 });
    expect(ctx.step.run.mock.calls.map(([id]) => id)).toEqual([
      "check",
      "alert-1",
      "alert-2",
    ]);
    const messages = await listNotifications();
    expect(messages).toHaveLength(2);
    expect(messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          recipient: "operations",
          message: "2 of 11 model calls failed in the last hour (18%).",
          link: "/admin/traces",
        }),
        expect.objectContaining({
          recipient: "operations",
          message:
            "Model spend in the last 24 hours is $5.50, over the $5.00 budget.",
        }),
      ]),
    );
  });

  it("stays quiet when the hour is healthy and the day under budget", async () => {
    for (let i = 0; i < 12; i++) await call();
    // Failures older than the hour don't count toward its rate.
    for (let i = 0; i < 5; i++) await call({ ok: false, hoursAgo: 3 });

    const { result, ctx } = await run();

    expect(result).toEqual({ alerts: 0 });
    expect(ctx.step.run.mock.calls.map(([id]) => id)).toEqual(["check"]);
    expect(await listNotifications()).toHaveLength(0);
  });

  it("sends one message about the hour's dead letters, however many", async () => {
    await query(
      `insert into dead_letters (run_id, source, event, error, created_at)
       select i::text, 'sync', '{}', 'x', now() - i * interval '25 minutes'
       from generate_series(1, 3) i`,
    );
    expect((await run()).result).toEqual({ alerts: 1 });
    expect(await listNotifications()).toEqual([
      expect.objectContaining({
        recipient: "operations",
        message: "2 jobs gave up in the last hour.",
        link: "/admin/jobs",
      }),
    ]);
  });
});

describe("the queue", () => {
  it("raises one alert for the documents unread for over 30 minutes", async () => {
    await query(
      `insert into inbox (name, media_type, bytes, uploader, status, updated_at)
       select 'a.pdf', 'application/pdf', '', 'user:1', status,
         now() - make_interval(mins => mins)
       from (values ('received', 29), ('received', 31), ('received', 90),
         ('awaiting_review', 90)) as rows (status, mins)`,
    );
    expect((await run()).result).toEqual({ alerts: 1 });
    expect(await listNotifications()).toEqual([
      expect.objectContaining({
        message: "2 documents have waited over 30 minutes to be read.",
        link: "/admin/inbox",
      }),
    ]);
  });
});

describe("the events", () => {
  it("raises an alert for the consumer that left some for over 30 minutes", async () => {
    await query(
      `insert into events (topic, version, data, created_at)
       select 'request.created', 1, '{}', now() - make_interval(mins => mins)
       from unnest(array[90, 31, 29]) as mins`,
    );
    // The notices are up to date, and the analytics never started.
    await query(
      `insert into event_offsets (consumer, tx, id)
       select 'notifications', tx, id from events order by tx desc, id desc limit 1`,
    );
    expect((await run()).result).toEqual({ alerts: 1 });
    expect(await listNotifications()).toEqual([
      expect.objectContaining({
        message: "2 events have waited over 30 minutes for Analytics.",
        link: "/admin/jobs",
      }),
    ]);
  });
});

describe("alertsOf", () => {
  const quiet = { calls: 0, errors: 0, dollars: 0 };

  it("needs at least 10 calls before a failure rate counts", () => {
    expect(alertsOf({ calls: 9, errors: 5, dollars: 0 }, quiet, 5)).toEqual([]);
  });

  it("alerts only over 10%, not at exactly 10%", () => {
    expect(alertsOf({ calls: 10, errors: 1, dollars: 0 }, quiet, 5)).toEqual(
      [],
    );
    expect(alertsOf({ calls: 10, errors: 2, dollars: 0 }, quiet, 5)).toEqual([
      "2 of 10 model calls failed in the last hour (20%).",
    ]);
  });

  it("alerts only over the budget, not at it", () => {
    expect(alertsOf(quiet, { calls: 1, errors: 0, dollars: 5 }, 5)).toEqual([]);
    expect(
      alertsOf(quiet, { calls: 1, errors: 0, dollars: 5.01 }, 5),
    ).toHaveLength(1);
  });
});
