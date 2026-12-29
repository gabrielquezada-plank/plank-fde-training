import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { ClearChats } from "@/app/settings/_components/clear-chats";

vi.mock("@/lib/history-actions", () => ({ forgetAllConversations: vi.fn() }));

describe("ClearChats", () => {
  it("renders on the server with no conversations here and the button on, for the server's copies", () => {
    const markup = renderToStaticMarkup(<ClearChats />);

    expect(markup).toContain("No conversations are saved in this browser.");
    expect(markup).toContain(">Clear all chats<");
    expect(markup).not.toMatch(/ disabled=""/);
  });
});
