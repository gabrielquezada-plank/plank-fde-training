import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// The embedded database has one connection, so it can't hold one transaction
// open beside another. This runs on the Postgres of this machine, in a
// database of its own, and skips where there is none.
const HERE = "postgres://localhost";
const NAME = `workbot_events_${process.pid}`;
const connect = (name: string) =>
  postgres(`${HERE}/${name}`, {
    max: 1,
    connect_timeout: 2,
    onnotice: () => {},
  });

const admin = connect("postgres");
const found = await admin`select 1`.then(
  () => true,
  () => false,
);

describe.skipIf(!found)("events on Postgres", () => {
  beforeAll(async () => {
    await admin.unsafe(`create database ${NAME}`);
    vi.stubEnv("DATABASE_URL", `${HERE}/${NAME}`);
  });
  afterAll(async () => {
    await admin.unsafe(`drop database if exists ${NAME} with (force)`);
    await admin.end();
  });

  it("holds every event back while an earlier one isn't committed, then gives both in order", async () => {
    const { query } = await import("@/lib/db");
    const { deliver, positions } = await import("@/lib/events");
    const { CUSTOMER } = await import("@/lib/env");
    const { createRequest } = await import("@/lib/requests");
    const { listNotifications } = await import("@/lib/notify");
    const input = { details: "It sticks.", team: "support" };
    await query("select 1");

    const other = connect(NAME);
    let commit = () => {};
    let written = () => {};
    const waiting = new Promise<void>((resolve) => (written = resolve));
    const slow = other.begin(async (tx) => {
      await tx`select set_config('app.tenant', ${CUSTOMER}, true)`;
      const [{ id }] = await tx`
        insert into requests (title, details, team)
        values ('Slow', 'It sticks.', 'support') returning id`;
      await tx`insert into events (topic, version, data)
        values ('request.created', 1, jsonb_build_object('requestId', ${id}::text,
          'team', 'support', 'priority', 'normal', 'channel', 'form', 'visitor', null))`;
      written();
      await new Promise<void>((resolve) => (commit = resolve));
    });
    await waiting;

    await createRequest({ title: "Quick", ...input });
    expect(await deliver("notifications")).toBe("done");
    expect(await listNotifications()).toEqual([]);
    expect((await positions())[0]).toMatchObject({ behind: 1 });

    commit();
    await slow;
    await deliver("notifications");
    expect(
      await query("select message from notifications order by event"),
    ).toEqual([
      { message: 'New normal-priority request: "Slow".' },
      { message: 'New normal-priority request: "Quick".' },
    ]);
    await other.end();
  });
});
