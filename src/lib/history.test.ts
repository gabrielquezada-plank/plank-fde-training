import type { UIMessage } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { channelOf } from "@/lib/channel-model";
import { query } from "@/lib/db";
import {
  addMessages,
  deleteConversation,
  deleteConversations,
  MAX_MESSAGES,
  openConversation,
  readConversation,
} from "@/lib/history";
import {
  forgetAllConversations,
  forgetConversation,
} from "@/lib/history-actions";

const owner = vi.hoisted(() => ({ id: "ana" as string | undefined }));
vi.mock("@/lib/memory-owner", () => ({ memoryOwner: async () => owner.id }));

const says = (id: string): UIMessage => ({
  id,
  role: "user",
  parts: [{ type: "text", text: `Message ${id}` }],
});
const ids = async (id = "c1", person = "ana") =>
  (await readConversation(id, person))?.map((m) => m.id);

beforeEach(async () => {
  await query("delete from conversations");
  owner.id = "ana";
});

describe("a conversation", () => {
  it("starts empty, and keeps each message with its channel", async () => {
    expect(await openConversation("c1", "ana")).toEqual([]);
    await addMessages("c1", "ana", "web", [says("a")]);
    await addMessages("c1", "ana", "whatsapp", [says("b")]);
    const messages = (await openConversation("c1", "ana"))!;
    expect(messages[0]).toMatchObject(says("a"));
    expect(messages.map(channelOf)).toEqual(["web", "whatsapp"]);
  });

  it("is another person's to no one: not to read, add to or delete", async () => {
    await openConversation("c1", "ana");
    await addMessages("c1", "ana", "web", [says("a")]);

    expect(await openConversation("c1", "bo")).toBeUndefined();
    expect(await readConversation("c1", "bo")).toBeUndefined();
    await addMessages("c1", "bo", "web", [says("b")]);
    await deleteConversation("c1", "bo");
    await deleteConversations("bo");

    expect(await ids()).toEqual(["a"]);
  });

  it("keeps both of 2 saves at once, and a message only once", async () => {
    await openConversation("c1", "ana");
    await Promise.all([
      addMessages("c1", "ana", "web", [says("a"), says("b")]),
      addMessages("c1", "ana", "whatsapp", [says("c"), says("d")]),
    ]);
    await addMessages("c1", "ana", "web", [says("b"), says("e")]);
    await addMessages("c1", "ana", "web", [says("e")]);
    expect((await ids())!.sort()).toEqual(["a", "b", "c", "d", "e"]);
    expect((await ids())!.at(-1)).toBe("e");
  });

  it("keeps its newest messages when it is full", async () => {
    await openConversation("c1", "ana");
    const all = Array.from({ length: MAX_MESSAGES + 3 }, (_, i) =>
      says(`${i}`),
    );
    await addMessages("c1", "ana", "web", all.slice(0, 10));
    await addMessages("c1", "ana", "web", all.slice(10));
    expect(await ids()).toEqual(all.slice(3).map((m) => m.id));
  });

  it("isn't brought back by a reply that ends after it was deleted", async () => {
    await openConversation("c1", "ana");
    await forgetConversation("c1");
    await addMessages("c1", "ana", "web", [says("a")]);
    expect(await ids()).toBeUndefined();
  });
});

describe("forgetting", () => {
  it("deletes only the caller's, and nothing for a caller who is nobody", async () => {
    await openConversation("c1", "ana");
    await openConversation("c2", "ana");
    await openConversation("c3", "bo");

    owner.id = undefined;
    await forgetConversation("c1");
    await forgetAllConversations();
    expect(await ids("c1")).toEqual([]);

    owner.id = "ana";
    await forgetConversation("c3");
    await forgetConversation({ id: "c1" });
    expect(await ids("c1")).toEqual([]);
    await forgetAllConversations();
    expect(await ids("c1")).toBeUndefined();
    expect(await ids("c2")).toBeUndefined();
    expect(await ids("c3", "bo")).toEqual([]);
  });
});
