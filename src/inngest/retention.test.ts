import { InngestTestEngine } from "@inngest/test";
import { beforeEach, describe, expect, it } from "vitest";

import { retention } from "@/inngest/retention";
import { createUser, issueKey, startSession } from "@/lib/auth";
import { settings } from "@/lib/customer";
import { query } from "@/lib/db";
import type { Letter } from "@/lib/document-model";
import { saveDocument, listDocuments } from "@/lib/documents";
import {
  fileOf,
  getItem,
  INBOX_STATUSES,
  receive,
  updateItem,
  type InboxStatus,
} from "@/lib/inbox";
import { createRequest } from "@/lib/requests";

const {
  traces,
  measurements,
  documentFiles,
  sheets,
  conversations,
  senders,
  messages,
  deadLetters,
  events,
} = settings.retentionDays;
const NOTHING = {
  traces: 0,
  cacheReads: 0,
  syncLog: 0,
  documentFiles: 0,
  sheets: 0,
  conversations: 0,
  senders: 0,
  inbound: 0,
  outbound: 0,
  deadLetters: 0,
  events: 0,
  replyParts: 0,
  linkCodes: 0,
  chatState: 0,
  sessions: 0,
};

const run = async () =>
  (
    await new InngestTestEngine({ function: retention }).execute({
      events: [{ name: "retention/requested", data: { by: "test" } }] as never,
    })
  ).result;

// Rows an hour past their window go; rows an hour short of it stay.
const HOUR = 1 / 24;
const aged = (days: number) => [days + HOUR, days - HOUR];
const ago = (param: string) => `now() - ${param}::float8 * interval '1 day'`;

const happened = (days: number) =>
  query(
    `insert into events (topic, version, data, created_at)
     values ('request.created', 1, '{}', ${ago("$1")})`,
    [days],
  );
/** Moves a consumer to the end of the events. */
const readTo = (consumer: string) =>
  query(
    `insert into event_offsets (consumer, tx, id)
     select $1, tx, id from events order by tx desc, id desc limit 1`,
    [consumer],
  );

const trace = (days: number) =>
  query(
    `insert into traces (created_at, caller, name, model, input, output,
       cached, ms, ok)
     values (${ago("$1")}, 'v1', 'chat', 'claude-haiku-5-5', 1, 1, 0, 1, true)`,
    [days],
  );
const read = (days: number) =>
  query(
    `insert into cache_reads (outcome, age_seconds, at)
     values ('hit', 1, ${ago("$1")})`,
    [days],
  );
const synced = (days: number) =>
  query(
    `insert into sync_log (path, ticket_id, lag_seconds, at)
     values ('pull', 'github#1', 1, ${ago("$1")})`,
    [days],
  );
const sheet = (days: number) =>
  query(
    `insert into sheets (name, bytes, columns, row_count, created_at)
     values ('sales.xlsx', 'x', '[]', 1, ${ago("$1")})`,
    [days],
  );
const conversation = (days: number) =>
  query(
    `insert into conversations (id, person, updated_at)
     values (gen_random_uuid()::text, 'v1', ${ago("$1")})`,
    [days],
  );
const sender = (days: number, optedOut = false) =>
  query(
    `insert into channels
       (channel, address, person, conversation, linked_at, wrote_at, opted_out)
     values ('sms', $1::text, 'v1', 'c1', now(), ${ago("$2")}, $3)`,
    [`+1510555${days}${optedOut}`, days, optedOut],
  );
async function exchange(days: number) {
  await query(
    `insert into inbound (id, channel, address, text, received_at)
     values ($1::text, 'sms', '+15105550142', 'Hi', ${ago("$2")})`,
    [`SM${days}`, days],
  );
  await query(
    `insert into outbound (reply_to, channel, address, person, body, created_at)
     values ($1::text, 'sms', '+15105550142', 'v1', 'Hi', ${ago("$2")})`,
    [`SM${days}`, days],
  );
}
const letter = (days: number) =>
  query(
    `insert into dead_letters (run_id, source, event, error, created_at)
     values ($1::text, 'sync', '{}', 'x', ${ago("$2")})`,
    [`run-${days}`, days],
  );
async function upload(status: InboxStatus, days: number) {
  const { id } = await receive({
    name: "invoice.pdf",
    mediaType: "application/pdf",
    bytes: new Uint8Array([37, 80, 68, 70]),
    uploader: "ana",
  });
  await updateItem(id, { status, data: { total: 12 } });
  await query(`update inbox set updated_at = ${ago("$2")} where id = $1`, [
    id,
    days,
  ]);
  return id;
}
const total = async (table: string) =>
  (await query(`select 1 from ${table}`)).length;

beforeEach(async () => {
  for (const table of [
    "traces",
    "cache_reads",
    "sync_log",
    "inbox",
    "sheets",
    "conversations",
    "channels",
    "inbound",
    "outbound",
    "dead_letters",
    "events",
    "event_offsets",
    "reply_parts",
    "link_codes",
    "chat_state",
    "users",
    "requests",
  ]) {
    await query(`delete from ${table}`);
  }
});

describe("retention", () => {
  it("keeps an event until every consumer has read it, however old", async () => {
    await happened(events + 1);
    expect(await run()).toEqual(NOTHING);
    await readTo("notifications");
    expect(await run()).toEqual(NOTHING);
    await readTo("analytics");
    expect(await run()).toEqual({ ...NOTHING, events: 1 });
  });

  it("deletes what outlived its window, keeps the rest, and a second run deletes nothing", async () => {
    for (const days of aged(traces)) await trace(days);
    for (const days of aged(sheets)) await sheet(days);
    for (const days of aged(conversations)) await conversation(days);
    for (const days of aged(senders)) await sender(days);
    for (const days of aged(messages)) await exchange(days);
    for (const days of aged(deadLetters)) await letter(days);
    for (const days of aged(events)) await happened(days);
    await readTo("notifications");
    await readTo("analytics");
    await query(
      `insert into link_codes (person, hash, conversation, expires_at) values
         ('v1', 'a', 'c1', now() - interval '1 second'),
         ('v2', 'b', 'c1', now() + interval '1 minute')`,
    );
    await query(
      `insert into chat_state (key, value, expires_at) values
         ('old', '1', now() - interval '1 second'),
         ('new', '1', now() + interval '1 minute')`,
    );
    await query(
      `insert into reply_parts (reply, n, conversation, person, body, created_at)
       values ('cut', 0, 'c1', 'v1', '', now() - interval '61 seconds'),
         ('new', 0, 'c1', 'v1', '', now())`,
    );
    for (const days of aged(measurements)) {
      await read(days);
      await synced(days);
    }
    const [old, recent] = [
      await upload("stored", documentFiles + HOUR),
      await upload("stored", documentFiles - HOUR),
    ];
    const user = await createUser({
      name: "Ana",
      kind: "person",
      role: "agent",
    });
    const key = await issueKey(user.id);
    await startSession(key);
    await query("update sessions set expires_at = now() - interval '1 second'");
    // Written directly: signing in clears expired sessions too.
    await query(
      `insert into sessions (hash, key_id, expires_at)
       select 'live', id, now() + interval '1 day' from keys`,
    );

    expect(await run()).toEqual({
      traces: 1,
      cacheReads: 1,
      syncLog: 1,
      documentFiles: 1,
      sheets: 1,
      conversations: 1,
      senders: 1,
      inbound: 1,
      outbound: 1,
      deadLetters: 1,
      events: 1,
      replyParts: 1,
      linkCodes: 1,
      chatState: 1,
      sessions: 1,
    });
    for (const table of [
      "traces",
      "cache_reads",
      "sync_log",
      "sheets",
      "conversations",
      "channels",
      "inbound",
      "outbound",
      "dead_letters",
      "events",
      "reply_parts",
      "link_codes",
      "chat_state",
      "sessions",
    ]) {
      expect(await total(table), table).toBe(1);
    }
    expect(await fileOf(old)).toBeUndefined();
    expect((await fileOf(recent))?.bytes).toHaveLength(4);

    expect(await run()).toEqual(NOTHING);
  });

  it("keeps an opt-out for good, without the person or the chat behind it", async () => {
    await sender(1000, true);
    expect((await run()) as object).toEqual(NOTHING);
    const [row] = await query("select * from channels");
    expect(row).toMatchObject({ opted_out: true, linked_at: null });
    expect(row.person).toBe(`sms:${row.address}`);
    expect(row.conversation).not.toBe("c1");
  });

  it("clears a file only once its run has ended, whatever its age", async () => {
    const kept: InboxStatus[] = [];
    const ids = new Map<InboxStatus, string>();
    for (const status of INBOX_STATUSES) {
      ids.set(status, await upload(status, 1000));
    }
    await run();
    for (const [status, id] of ids) if (await fileOf(id)) kept.push(status);
    expect(kept).toEqual(["received", "extracted", "awaiting_review"]);
  });

  it("keeps the row and what was read from the document, in the inbox and on its request", async () => {
    const id = await upload("stored", 1000);
    const request = await createRequest({
      title: "Letter",
      details: "From Bright Labels.",
      team: "finance",
      priority: "normal",
    });
    await saveDocument({
      requestId: request.id,
      type: "letter",
      name: "letter.pdf",
      data: {
        from: "Dana Cole",
        to: null,
        date: null,
        subject: null,
        summary: "A price change.",
        fields: [],
        requested: null,
      } satisfies Letter,
      confidence: {},
      review: [],
      path: null,
    });
    const before = await getItem(id);
    await run();
    expect(await getItem(id)).toEqual(before);
    expect(before?.data).toEqual({ total: 12 });
    expect(await listDocuments(request.id)).toHaveLength(1);
  });
});
