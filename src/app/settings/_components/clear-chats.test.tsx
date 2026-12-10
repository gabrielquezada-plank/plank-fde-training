import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ClearChats } from "@/app/settings/_components/clear-chats";

describe("ClearChats", () => {
  it("renders on the server with no conversations and the button disabled", () => {
    const markup = renderToStaticMarkup(<ClearChats />);

    expect(markup).toContain("No conversations are saved in this browser.");
    expect(markup).toMatch(/<button[^>]*disabled[^>]*>Clear all chats</);
  });
});
