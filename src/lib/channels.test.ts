import type { UIMessage } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createUser, issueKey, listUsers, revokeKey } from "@/lib/auth";
import {
  makePhoneCode,
  makeSlackCode,
  unlinkChannel,
} from "@/lib/channel-actions";
import type { Address } from "@/lib/channel-model";
import { linkCode, linkCommand, listLinks, senderOf } from "@/lib/channels";
import { chatToolsFor } from "@/lib/chat";
import { query } from "@/lib/db";
import { addMessages, openConversation, readConversation } from "@/lib/history";
import { LINK_ATTEMPTS, LINK_CODES } from "@/lib/rate-limit";
import type { Role } from "@/lib/roles";

const from = vi.hoisted(() => ({
  visitor: undefined as string | undefined,
  headers: new Headers(),
}));
vi.mock("next/headers", () => ({
  headers: async () => from.headers,
  cookies: async () => ({
    get: () => from.visitor && { value: from.visitor },
  }),
}));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));

const ANA = "5f0c2a1e-0000-4000-8000-000000000001";
const BO = "5f0c2a1e-0000-4000-8000-000000000002";
const phone: Address = { channel: "whatsapp", address: "+15105550142" };
const other: Address = { channel: "sms", address: "+15105550199" };
const FAILED = /didn't work/;

const link = async (address: Address, person: string, conversation = "c1") =>
  linkCommand(address, `link ${await linkCode(person, conversation)}`);
async function employee(role: Role, name = role) {
  const user = await createUser({ name, kind: "person", role });
  return { user, key: await issueKey(user.id), person: `user:${user.id}` };
}

beforeEach(async () => {
  for (const table of [
    "channels",
    "link_codes",
    "conversations",
    "rate_limits",
    "users",
  ]) {
    await query(`delete from ${table}`);
  }
  from.visitor = ANA;
  from.headers = new Headers();
});

describe("a number that never sent a code", () => {
  it("is a person of its own, with one conversation and the public's tools", async () => {
    const sender = await senderOf(phone);
    expect(sender).toMatchObject({
      person: "whatsapp:+15105550142",
      optedOut: false,
      user: undefined,
    });
    expect(await senderOf(phone)).toEqual(sender);
    // The same number by SMS is another claim, not the same person.
    const sms = await senderOf({ ...phone, channel: "sms" });
    expect(sms.person).toBe("sms:+15105550142");
    expect(sms.conversation).not.toBe(sender.conversation);
  });
});

describe("a code", () => {
  it("links the address to the person and their conversation, once", async () => {
    const code = await linkCode(ANA, "c1");
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    const [row] = await query("select * from link_codes");
    expect(JSON.stringify(row)).not.toContain(code);

    const before = await senderOf(phone);
    // As a phone's keyboard may write it.
    expect(await linkCommand(phone, ` Link  ${code.toLowerCase()} \n`)).toMatch(
      /^Linked\./,
    );
    expect(await senderOf(phone)).toMatchObject({
      person: ANA,
      conversation: "c1",
    });
    expect(before.person).not.toBe(ANA);

    expect(await linkCommand(other, `link ${code}`)).toMatch(FAILED);
    expect((await senderOf(other)).person).toBe("sms:+15105550199");
  });

  it("links one of 2 phones that send it at once", async () => {
    const text = `link ${await linkCode(ANA, "c1")}`;
    const replies = await Promise.all([
      linkCommand(phone, text),
      linkCommand(other, text),
    ]);
    expect(replies.filter((reply) => FAILED.test(reply!))).toHaveLength(1);
    expect(await listLinks(ANA)).toHaveLength(1);
  });

  it("links nothing when it's wrong, expired or replaced by a newer one", async () => {
    const older = await linkCode(ANA, "c1");
    const expired = await linkCode(ANA, "c1");
    await query("update link_codes set expires_at = now()");
    for (const code of ["AAAAAAAA", older, expired]) {
      expect(await linkCommand(phone, `link ${code}`)).toMatch(FAILED);
    }
    expect((await senderOf(phone)).person).toBe("whatsapp:+15105550142");
  });

  it("is refused after too many tries from one phone, and still works from another", async () => {
    for (let i = 0; i < LINK_ATTEMPTS.limit; i++) {
      await linkCommand(phone, "link AAAAAAAA");
    }
    const text = `link ${await linkCode(ANA, "c1")}`;
    expect(await linkCommand(phone, text)).toBe(LINK_ATTEMPTS.message);
    expect(await linkCommand(other, text)).toMatch(/^Linked\./);
  });

  it.each([
    "link me the policy",
    "link",
    "Can you link AAAAAAAA?",
    "unlink it",
  ])("leaves %j to the assistant", async (text) => {
    expect(await linkCommand(phone, text)).toBeUndefined();
  });

  it("moves a linked number to the new person, and merges nothing", async () => {
    await openConversation("c1", ANA);
    const said: UIMessage = {
      id: "m1",
      role: "user",
      parts: [{ type: "text", text: "Hi" }],
    };
    await addMessages("c1", ANA, "whatsapp", [said]);
    await link(phone, ANA);
    await link(phone, BO, "c2");

    expect(await senderOf(phone)).toMatchObject({
      person: BO,
      conversation: "c2",
    });
    expect(await listLinks(ANA)).toEqual([]);
    expect(await readConversation("c1", ANA)).toHaveLength(1);
    expect(await readConversation("c2", BO)).toBeUndefined();
  });
});

describe("a linked user", () => {
  it("gets the tools of their role, as it is at each message", async () => {
    const tools = async (address: Address) =>
      Object.keys(chatToolsFor((await senderOf(address)).user?.role));
    for (const role of ["viewer", "agent"] as const) {
      const { person, user } = await employee(role);
      await link(phone, person);
      expect((await senderOf(phone)).user).toEqual(user);
      expect(await tools(phone)).toEqual(Object.keys(chatToolsFor(role)));
    }
    expect(await tools(phone)).toContain("save_note");
    await query("update users set role = 'viewer'");
    expect(await tools(phone)).not.toContain("save_note");

    await link(phone, ANA);
    expect(await tools(phone)).toEqual(Object.keys(chatToolsFor()));
    expect(await tools(phone)).not.toContain("web_search");
  });

  it("loses the phone's access with their keys, and a new key doesn't bring it back", async () => {
    const { person, user } = await employee("agent");
    await link(phone, person);
    await link(other, person);
    const [{ keys }] = await listUsers();
    await revokeKey(keys[0].id);

    const after = await senderOf(phone);
    expect(after).toMatchObject({
      person: "whatsapp:+15105550142",
      user: undefined,
    });
    expect(after.conversation).not.toBe("c1");

    // The other phone wrote nothing in between.
    await issueKey(user.id);
    expect(await listLinks(person)).toEqual([]);
    expect((await senderOf(other)).user).toBeUndefined();
  });
});

describe("unlinking", () => {
  it("works by a message, and leaves the chat with its person", async () => {
    await link(phone, ANA);
    expect(await linkCommand(phone, "Unlink")).toMatch(/^Unlinked\./);
    expect(await senderOf(phone)).toMatchObject({
      person: "whatsapp:+15105550142",
    });
    expect((await senderOf(phone)).conversation).not.toBe("c1");
    expect(await linkCommand(phone, "unlink")).toMatch(/isn't linked/);
  });

  it("works from the settings page, for the person's own links only", async () => {
    await link(phone, ANA);
    const [{ id, ending }] = await listLinks(ANA);
    expect(ending).toBe("0142");
    from.visitor = BO;
    await unlinkChannel(id);
    from.visitor = undefined;
    await unlinkChannel(id);
    expect(await listLinks(ANA)).toHaveLength(1);
    from.visitor = ANA;
    await unlinkChannel("no id");
    await unlinkChannel(id);
    expect(await listLinks(ANA)).toEqual([]);
  });

  it("keeps an opt-out", async () => {
    await link(phone, ANA);
    await query("update channels set opted_out = true");
    await linkCommand(phone, "unlink");
    expect((await senderOf(phone)).optedOut).toBe(true);
  });
});

describe("asking for a code", () => {
  it("gives one for the caller's own chat, and none for another's or an unsaved one", async () => {
    await openConversation("c1", ANA);
    const made = await makePhoneCode("c1");
    if ("error" in made) throw new Error(made.error);
    await linkCommand(phone, `link ${made.code}`);
    expect((await senderOf(phone)).conversation).toBe("c1");

    const none = { error: expect.stringContaining("Send a message") };
    expect(await makePhoneCode("c2")).toEqual(none);
    expect(await makePhoneCode({ id: "c1" })).toEqual(none);
    for (const visitor of [BO, undefined]) {
      from.visitor = visitor;
      expect(await makePhoneCode("c1")).toEqual(none);
    }
    expect(await query("select 1 from link_codes")).toEqual([]);
  });

  it("stops after too many", async () => {
    await openConversation("c1", ANA);
    for (let i = 0; i < LINK_CODES.limit; i++) await makePhoneCode("c1");
    expect(await makePhoneCode("c1")).toEqual({ error: LINK_CODES.message });
  });

  it("links Slack to the signed-in user, in a conversation of its own", async () => {
    const { key, person, user } = await employee("viewer");
    from.headers = new Headers({ authorization: `Bearer ${key}` });
    const made = await makeSlackCode();
    if ("error" in made) throw new Error(made.error);
    const slack: Address = { channel: "slack", address: "U0EXAMPLE" };
    await linkCommand(slack, `link ${made.code}`);
    expect(await senderOf(slack)).toMatchObject({ person, user });
    expect(await listLinks(person)).toMatchObject([
      { channel: "slack", ending: null },
    ]);
  });
});
