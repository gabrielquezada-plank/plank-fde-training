import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Chat, isAtBottom, sendsOnEnter } from "@/components/chat/chat";

describe("Chat", () => {
  it("renders an empty conversation with a message box and Send", () => {
    const markup = renderToStaticMarkup(<Chat id="test" />);

    expect(markup).toContain('placeholder="Message WorkBot"');
    expect(markup).toContain("Send");
    expect(markup).not.toContain("Stop");
  });

  it("follows the stream only while the reader is near the bottom", () => {
    expect(
      isAtBottom({ scrollTop: 560, scrollHeight: 1000, clientHeight: 400 }),
    ).toBe(true);
    expect(
      isAtBottom({ scrollTop: 200, scrollHeight: 1000, clientHeight: 400 }),
    ).toBe(false);
  });

  it("sends on Enter, and adds a line on Shift+Enter or while composing", () => {
    expect(sendsOnEnter({ key: "Enter", shiftKey: false })).toBe(true);
    expect(sendsOnEnter({ key: "Enter", shiftKey: true })).toBe(false);
    expect(
      sendsOnEnter({ key: "Enter", shiftKey: false, isComposing: true }),
    ).toBe(false);
    expect(sendsOnEnter({ key: "a", shiftKey: false })).toBe(false);
  });
});
