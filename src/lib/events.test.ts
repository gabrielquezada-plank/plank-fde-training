import { InngestTestEngine } from "@inngest/test";
import { after } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { inngest } from "@/inngest/client";
import { deliverEvents } from "@/inngest/deliver-events";
import { capture } from "@/lib/analytics";
import { withTrace } from "@/lib/caller";
import { query } from "@/lib/db";
import { keepLetter, listLetters, sendBack } from "@/lib/dead-letters";
import { dispatchEvents } from "@/lib/event-actions";
import { deliver, positions } from "@/lib/events";
import { handOff } from "@/lib/handoff";
import { listNotifications } from "@/lib/notify";
import { createRequest, deleteRequest } from "@/lib/requests";

vi.mock("@/lib/auth", async () =>
  (await import("@/lib/fixtures/signed-in")).signedIn("admin"),
);
vi.mock("@/lib/env", async (original) => ({
  ...(await original<typeof import("@/lib/env")>()),
  POSTHOG_KEY: "phc_test",
}));
vi.mock("@/lib/analytics", () => ({ capture: vi.fn() }));
vi.mock("next/server", () => ({ after: vi.fn() }));
const send = vi.spyOn(inngest, "send");
const answer = (status: number) => new Response(null, { status });

beforeEach(async () => {
  for (const table of [
    "requests",
    "events",
    "event_offsets",
    "notifications",
    "dead_letters",
    "rate_limits",
  ]) {
    await query(`delete from ${table}`);
  }
  vi.mocked(capture)
    .mockReset()
    .mockImplementation(async () => answer(200));
  vi.mocked(after).mockReset();
  send.mockReset().mockResolvedValue({ ids: [] });
});

const file = (title = "Fix the door") =>
  createRequest(
    { title, details: "It sticks. Call Ana.", team: "support" },
    "form",
  );
const event = (topic: string, version: number, data: object = {}) =>
  query(
    "insert into events (topic, version, data) values ($1, $2, $3::text::jsonb)",
    [topic, version, JSON.stringify(data)],
  );
const told = async () =>
  (await listNotifications()).map(({ message }) => message);
const at = async (name: string) =>
  (await positions()).find(({ consumer }) => consumer === name);

/** One run, with its sleeps skipped. */
const run = (data: object = {}) =>
  new InngestTestEngine({ function: deliverEvents }).execute({
    events: [{ name: "events/requested", data }] as never,
    // The engine numbers a step's second use.
    steps: ["notifications-retry", "analytics-retry"].flatMap((id) =>
      [id, `${id}:1`].map((id) => ({ id, handler: () => {} })),
    ),
  });

describe("filing a request", () => {
  it("writes its event, without what the person wrote, and asks for a delivery", async () => {
    const { id } = await file();
    expect(await query("select data from events")).toEqual([
      {
        data: {
          requestId: id,
          team: "support",
          priority: "normal",
          channel: "form",
          visitor: null,
        },
      },
    ]);
    expect(send).not.toHaveBeenCalled();
    await (vi.mocked(after).mock.calls[0][0] as () => Promise<void>)();
    expect(send).toHaveBeenCalledOnce();
  });

  it("files it when no delivery can be asked for", async () => {
    vi.mocked(after).mockImplementation(() => {
      throw new Error("outside a request scope");
    });
    await file();
    expect(await query("select 1 from events")).toHaveLength(1);
  });

  it("writes one for a hand-off, and none for what is added to it", async () => {
    const ask = () =>
      withTrace(
        {
          caller: "whatsapp:+15105550142",
          conversation: {
            id: "c1",
            owner: "whatsapp:+15105550142",
            channel: "whatsapp",
            replyTo: "WhatsApp",
            from: "whatsapp:+15105550142",
            messages: [
              { id: "m1", role: "user", parts: [{ type: "text", text: "Hi" }] },
            ],
          },
        },
        () => handOff.run({ reason: "Wants a refund" }),
      );
    await Promise.all([ask(), ask()]);
    await ask();
    expect(
      await query("select data->>'channel' as channel from events"),
    ).toEqual([{ channel: "hand_off" }]);
  });
});

describe("delivering", () => {
  it("tells the team and the analytics of each request, in order", async () => {
    const first = await file("One");
    await file("Two");
    expect((await run()).result).toEqual({
      notifications: "done",
      analytics: "done",
    });
    expect(await told()).toEqual([
      'New normal-priority request: "Two".',
      'New normal-priority request: "One".',
    ]);
    expect((await listNotifications())[1]).toMatchObject({
      recipient: "support",
      link: `/requests/${first.id}`,
    });
    expect(capture).toHaveBeenCalledTimes(2);
    expect(vi.mocked(capture).mock.calls[0]).toEqual([
      "request_submitted",
      null,
      {
        requestId: first.id,
        team: "support",
        priority: "normal",
        channel: "form",
      },
      expect.any(Date),
    ]);
  });

  it("notifies once, however often the event is read", async () => {
    await file();
    await deliver("notifications");
    await deliver("notifications");
    // As after a crash between the notice and the move.
    await query("delete from event_offsets");
    await deliver("notifications");
    await query("delete from event_offsets");
    await Promise.all([deliver("notifications"), deliver("notifications")]);
    expect(await told()).toHaveLength(1);
  });

  it("goes on past 100 events", async () => {
    await query(
      `insert into events (topic, version, data)
       select 'other.topic', 1, '{}' from generate_series(1, 150)`,
    );
    await file();
    await run();
    expect(await told()).toHaveLength(1);
    expect(await at("notifications")).toMatchObject({ behind: 0 });
  });

  it("skips a request that was deleted", async () => {
    await deleteRequest((await file()).id);
    await run();
    expect(await told()).toEqual([]);
    expect(capture).not.toHaveBeenCalled();
    expect(await at("analytics")).toMatchObject({ behind: 0 });
  });

  it("sets an unknown version aside, and delivers the ones after it", async () => {
    await event("request.created", 2);
    await file();
    await run();
    expect(await told()).toHaveLength(1);
    expect(capture).toHaveBeenCalledOnce();
    const letters = await listLetters();
    expect(letters.map(({ source }) => source).sort()).toEqual([
      "analytics",
      "notifications",
    ]);
    expect(letters[0].error).toContain(
      "No reader for request.created version 2",
    );
  });

  it("ignores a field it doesn't know", async () => {
    const { id } = await file();
    await query(`update events set data = data || '{"later": 1}'`);
    await deliver("notifications");
    expect((await listNotifications())[0].link).toBe(`/requests/${id}`);
  });

  it("tries a rejected event again, and forgets the failures once it works", async () => {
    await file();
    vi.mocked(capture)
      .mockResolvedValueOnce(answer(400))
      .mockResolvedValueOnce(answer(400));
    expect(await deliver("analytics")).toBe("failed");
    expect(await deliver("analytics")).toBe("failed");
    expect(await at("analytics")).toMatchObject({ behind: 1, failures: 2 });
    expect(await deliver("analytics")).toBe("done");
    expect(await at("analytics")).toMatchObject({ behind: 0, failures: 0 });
    expect(await listLetters()).toEqual([]);
  });

  it.each([
    ["answers 503", async () => answer(503)],
    ["answers 401", async () => answer(401)],
    ["can't be reached", () => Promise.reject(new Error("ECONNREFUSED"))],
  ])("waits, with no letter, when PostHog %s", async (_, broken) => {
    await file();
    vi.mocked(capture).mockImplementation(broken);
    for (let i = 0; i < 4; i++) {
      expect((await run()).result).toEqual({
        notifications: "done",
        analytics: "waiting",
      });
    }
    expect(await listLetters()).toEqual([]);
    expect(await at("analytics")).toMatchObject({ behind: 1, failures: 0 });
    vi.mocked(capture).mockImplementation(async () => answer(200));
    expect(await deliver("analytics")).toBe("done");
  });
});

describe("a letter for an event", () => {
  /** An event the analytics alone refused. */
  async function refused() {
    await file();
    vi.mocked(capture).mockImplementation(async () => answer(400));
    await run();
    vi.mocked(capture).mockReset().mockResolvedValue(answer(200));
    const [letter] = await listLetters();
    return letter;
  }

  it("runs only its consumer again when sent back", async () => {
    const letter = await refused();
    expect(letter).toMatchObject({ source: "analytics", owner: "WorkBot" });
    expect(await sendBack(letter.id, "user:1")).toBeUndefined();
    const { data } = send.mock.calls[0][0] as { data: object };
    await query("delete from notifications");
    await run(data);
    expect(capture).toHaveBeenCalledOnce();
    expect(await told()).toEqual([]);
  });

  it("leaves another that can be sent back too, and none once its event is gone", async () => {
    const letter = await refused();
    await keepLetter("analytics", {
      event: { data: { run_id: "again", event: { data: letter.event } } },
      error: new Error("PostHog rejected the event: 400"),
    });
    expect((await listLetters())[0].event).toEqual(letter.event);
    await query("delete from events");
    expect(await sendBack(letter.id, "user:1")).toMatch(/event was deleted/);
  });
});

describe("dispatchEvents", () => {
  it("asks for a delivery, and says when the engine can't be reached", async () => {
    expect((await dispatchEvents()).message).toBeTruthy();
    expect(send).toHaveBeenCalledOnce();
    send.mockRejectedValueOnce(new Error("ECONNREFUSED"));
    expect((await dispatchEvents()).error).toMatch(/Try again/);
  });
});
