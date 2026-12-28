import type { UIMessage } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearConversations,
  deleteConversation,
  getConversations,
  getServerConversations,
  saveConversation,
  saveConversations,
  subscribe,
  titleOf,
  upsert,
} from "@/lib/conversations";

const user = (id: string, text: string): UIMessage => ({
  id,
  role: "user",
  parts: [{ type: "text", text }],
});
const reply = (id: string, text: string): UIMessage => ({
  id,
  role: "assistant",
  parts: [{ type: "text", text }],
});

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  });
  vi.stubGlobal("window", {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
});

describe("upsert", () => {
  it("titles a conversation from its first question and puts it first", () => {
    const older = upsert([], "a", [user("1", "Older question")], 1);
    const list = upsert(older, "b", [user("2", "  What is\n18% of 2450? ")], 2);

    expect(list.map((c) => c.id)).toEqual(["b", "a"]);
    expect(list[0].title).toBe("What is 18% of 2450?");
  });

  it("keeps the title and moves an updated conversation to the front", () => {
    let list = upsert([], "a", [user("1", "First question")], 1);
    list = upsert(list, "b", [user("2", "Another")], 2);
    list = upsert(
      list,
      "a",
      [
        user("1", "First question"),
        reply("2", "Answer"),
        user("3", "Follow-up"),
      ],
      3,
    );

    expect(list.map((c) => c.id)).toEqual(["a", "b"]);
    expect(list[0].title).toBe("First question");
    expect(list[0].messages).toHaveLength(3);
    expect(list[0].updatedAt).toBe(3);
  });

  it("cuts a long question to a short title", () => {
    const title = titleOf([user("1", "word ".repeat(30))]);

    expect(title.length).toBeLessThanOrEqual(60);
    expect(title.endsWith("…")).toBe(true);
  });
});

describe("the store", () => {
  it("reads back what it saved, and notifies subscribers", () => {
    const listener = vi.fn();
    const unsubscribe = subscribe(listener);

    saveConversation("a", [user("1", "Hello")]);

    expect(listener).toHaveBeenCalledOnce();
    expect(getConversations()).toMatchObject([{ id: "a", title: "Hello" }]);
    unsubscribe();
    saveConversations([]);
    expect(listener).toHaveBeenCalledOnce();
  });

  it("returns the same array while the stored data is unchanged", () => {
    saveConversation("a", [user("1", "Hello")]);

    expect(getConversations()).toBe(getConversations());
  });

  it("reads missing or unreadable data as no conversations", () => {
    expect(getConversations()).toEqual([]);
    localStorage.setItem("workbot.conversations", "{not json");
    expect(getConversations()).toEqual([]);
  });

  it("keeps the valid conversations when one stored entry is bad", () => {
    const good = upsert([], "good", [user("1", "Still here")], 1)[0];
    localStorage.setItem(
      "workbot.conversations",
      JSON.stringify([good, { id: 1 }]),
    );

    expect(getConversations().map((c) => c.id)).toEqual([good.id]);

    saveConversation("new", [user("2", "Fresh")]);

    const ids = getConversations().map((c) => c.id);
    expect(ids).toContain("new");
    expect(ids).toContain(good.id);
    expect(ids).toHaveLength(2);
  });

  it("gives the server a constant empty list", () => {
    expect(getServerConversations()).toEqual([]);
    expect(getServerConversations()).toBe(getServerConversations());
  });
});

describe("deleting", () => {
  it("deletes one conversation and keeps the others in order", () => {
    saveConversation("a", [user("1", "First")]);
    saveConversation("b", [user("2", "Second")]);
    saveConversation("c", [user("3", "Third")]);

    deleteConversation("b");

    expect(getConversations().map((c) => c.id)).toEqual(["c", "a"]);
  });

  it("ignores an id it does not hold", () => {
    saveConversation("a", [user("1", "First")]);
    deleteConversation("nope");
    expect(getConversations().map((c) => c.id)).toEqual(["a"]);
  });

  it("clears every conversation and notifies subscribers", () => {
    saveConversation("a", [user("1", "First")]);
    saveConversation("b", [user("2", "Second")]);
    const listener = vi.fn();
    const unsubscribe = subscribe(listener);

    clearConversations();

    expect(getConversations()).toEqual([]);
    expect(listener).toHaveBeenCalledOnce();
    unsubscribe();
  });
});

describe("blocked storage", () => {
  it("reads as no conversations and saves nothing, without throwing", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("SecurityError");
      },
    });

    expect(getConversations()).toEqual([]);
    expect(() => saveConversation("a", [user("1", "Hello")])).not.toThrow();
  });
});

describe("a signed-in user's conversations", () => {
  it("are a list of their own, apart from other users' and the signed-out one", () => {
    saveConversation("c1", [user("m1", "What is ticket #4?")], "ana");
    saveConversation("c2", [user("m2", "Opening hours?")]);

    expect(getConversations("ana").map((c) => c.id)).toEqual(["c1"]);
    expect(getConversations("bo")).toEqual([]);
    expect(getConversations().map((c) => c.id)).toEqual(["c2"]);

    clearConversations();
    expect(getConversations("ana")).toHaveLength(1);
    deleteConversation("c1", "ana");
    expect(getConversations("ana")).toEqual([]);
  });
});
