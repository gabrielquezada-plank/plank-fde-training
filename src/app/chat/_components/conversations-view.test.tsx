import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { ConversationsView } from "@/app/chat/_components/conversations-view";

const { list } = vi.hoisted(() => ({
  list: [] as { id: string; title: string; messages: unknown[] }[],
}));

vi.mock("@/lib/conversations", () => ({
  getServerConversations: () => list,
  getConversations: () => list,
  subscribe: () => () => {},
  saveConversation: vi.fn(),
  deleteConversation: vi.fn(),
}));

vi.mock("@/lib/history-actions", () => ({ forgetConversation: vi.fn() }));

vi.mock("@/lib/channel-actions", () => ({ makePhoneCode: vi.fn() }));

describe("ConversationsView", () => {
  it("shows an empty state in the Conversations nav with no stored chats", () => {
    list.length = 0;
    const markup = renderToStaticMarkup(
      <ConversationsView assistant="WorkBot" newId="new" />,
    );

    expect(markup).toMatch(
      /aria-label="Conversations"[\s\S]*No saved chats yet\./,
    );
  });

  it("lists the one stored conversation and drops the empty state", () => {
    list.length = 0;
    list.push({ id: "c1", title: "Leave policy", messages: [] });
    const markup = renderToStaticMarkup(
      <ConversationsView assistant="WorkBot" newId="new" />,
    );

    expect(markup).toContain("Leave policy");
    expect(markup).toContain('aria-label="Delete conversation: Leave policy"');
    expect(markup).not.toContain("No saved chats yet.");
  });

  it("opens the chat whose reply is under way, when this browser has it", () => {
    list.length = 0;
    list.push({ id: "c1", title: "Leave policy", messages: [] });
    const open = (underWay?: string) =>
      renderToStaticMarkup(
        <ConversationsView
          assistant="WorkBot"
          newId="new"
          underWay={underWay}
        />,
      ).includes('aria-current="page"');

    expect(open("c1")).toBe(true);
    // Started on another device, or no reply at all: a new chat.
    expect(open("c2")).toBe(false);
    expect(open()).toBe(false);
  });
});
