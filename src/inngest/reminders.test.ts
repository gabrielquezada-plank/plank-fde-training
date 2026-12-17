import { InngestTestEngine } from "@inngest/test";
import { describe, expect, it } from "vitest";

import { reminders } from "@/inngest/reminders";
import { query } from "@/lib/db";
import { receive, updateItem } from "@/lib/inbox";
import { listNotifications } from "@/lib/notify";
import { createRequest, updateRequest } from "@/lib/requests";

/**
 * A document at review, its last change backdated by the given hours. Its
 * review fields are as given; null leaves the column unset, as a document
 * that names no fields has it.
 */
async function waiting(
  hours: number,
  review: string[] | null = ["number", "total"],
) {
  const item = await receive({
    name: `pallets-${crypto.randomUUID().slice(0, 8)}.png`,
    mediaType: "image/png",
    bytes: new Uint8Array([137, 80, 78, 71]),
    uploader: "visitor-1",
  });
  await updateItem(item.id, {
    status: "awaiting_review",
    ...(review ? { review } : {}),
  });
  await query(
    `update inbox set updated_at = now() - make_interval(hours => $2)
     where id = $1`,
    [item.id, hours],
  );
  return item;
}

/** A request for operations, filed the given days ago. */
async function filed(days: number, status?: "in_progress" | "done") {
  const request = await createRequest({
    title: `Replace the forklift battery ${crypto.randomUUID().slice(0, 8)}`,
    details: "The battery on forklift FL-3 no longer holds a charge.",
    team: "operations",
    priority: "normal",
  });
  if (status) await updateRequest(request.id, status);
  await query(
    `update requests set created_at = now() - make_interval(days => $2)
     where id = $1`,
    [request.id, days],
  );
  return request;
}

describe("reminders", () => {
  it("nudges old reviews and checks in on stale requests, a step each", async () => {
    const old = await waiting(30);
    const fresh = await waiting(2);
    const stale = await filed(8);
    const started = await filed(9, "in_progress");
    const recent = await filed(3);
    const done = await filed(10, "done");

    const t = new InngestTestEngine({ function: reminders });
    const { result, ctx } = await t.execute({
      events: [{ name: "reminders/requested", data: { by: "test" } }] as never,
    });

    expect(result).toEqual({ reminded: 1, checkedIn: 2 });
    const ids = ctx.step.run.mock.calls.map(([id]) => id);
    expect(ids).toEqual([
      "find-waiting",
      `remind-${old.id}`,
      "find-stale",
      `check-in-${started.id}`,
      `check-in-${stale.id}`,
    ]);
    expect(ids).not.toContain(`remind-${fresh.id}`);
    for (const request of [recent, done]) {
      expect(ids).not.toContain(`check-in-${request.id}`);
    }

    const messages = await listNotifications();
    expect(messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          recipient: "reviewers",
          message: `${old.name} has waited over a day for review: check number, total`,
          link: "/admin/inbox",
        }),
        expect.objectContaining({
          recipient: "operations",
          message: `"${stale.title}" has been open over a week. Is Operations still on it?`,
          link: `/requests/${stale.id}`,
        }),
      ]),
    );
    expect(messages).toHaveLength(3);
  });

  it("names the fields to check only when the review has some", async () => {
    const bare = await waiting(30, null);
    const checklist = await waiting(30, ["total", "due"]);

    const t = new InngestTestEngine({ function: reminders });
    await t.execute({
      events: [{ name: "reminders/requested", data: { by: "test" } }] as never,
    });

    const messages = await listNotifications();
    expect(messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          recipient: "reviewers",
          message: `${bare.name} has waited over a day for review.`,
          link: "/admin/inbox",
        }),
        expect.objectContaining({
          recipient: "reviewers",
          message: `${checklist.name} has waited over a day for review: check total, due`,
          link: "/admin/inbox",
        }),
      ]),
    );
  });
});
