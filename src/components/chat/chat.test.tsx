import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { MODEL_UNREACHABLE } from "@/app/api/chat/types";
import { Chat, isAtBottom, sendsOnEnter } from "@/components/chat/chat";

const chat = vi.hoisted(() => ({
  current: {
    messages: [],
    status: "ready",
    error: undefined,
    sendMessage: vi.fn(),
    stop: vi.fn(),
  } as Record<string, unknown>,
}));

vi.mock("@ai-sdk/react", () => ({
  useChat: () => chat.current,
}));

beforeEach(() => {
  chat.current = {
    messages: [],
    status: "ready",
    error: undefined,
    sendMessage: vi.fn(),
    stop: vi.fn(),
  };
});

describe("Chat", () => {
  it("renders an empty conversation with a message box and Send", () => {
    const markup = renderToStaticMarkup(<Chat assistant="WorkBot" id="test" />);

    expect(markup).toContain('placeholder="Message WorkBot"');
    expect(markup).toContain("Send");
    expect(markup).not.toContain("Stop");
  });

  it("shows the thinking dot and a disabled Send while submitted", () => {
    chat.current = { ...chat.current, status: "submitted" };

    const markup = renderToStaticMarkup(<Chat assistant="WorkBot" id="test" />);

    expect(markup).toContain('aria-label="WorkBot is thinking"');
    expect(markup).toMatch(/<button[^>]*disabled=""[^>]*>Send/);
  });

  it("swaps Send for Stop while streaming", () => {
    chat.current = { ...chat.current, status: "streaming" };

    const markup = renderToStaticMarkup(<Chat assistant="WorkBot" id="test" />);

    expect(markup).toContain(">Stop<");
    expect(markup).not.toContain(">Send<");
  });

  it("shows the rate-limit message in an alert", () => {
    chat.current = { ...chat.current, error: new Error("Too many requests") };

    const markup = renderToStaticMarkup(<Chat assistant="WorkBot" id="test" />);

    expect(markup).toContain('role="alert"');
    expect(markup).toContain(
      "You&#x27;ve reached this hour&#x27;s limit of messages. Try again later.",
    );
  });

  it("shows a generic error in an alert for any other error", () => {
    chat.current = { ...chat.current, error: new Error("boom") };

    const markup = renderToStaticMarkup(<Chat assistant="WorkBot" id="test" />);

    expect(markup).toContain('role="alert"');
    expect(markup).toContain("Something went wrong. Try again.");
  });

  it("shows the unreachable sentence and Retry, keeping the message on the page", () => {
    chat.current = {
      ...chat.current,
      messages: [
        {
          id: "1",
          role: "user",
          parts: [{ type: "text", text: "How much can I refund?" }],
        },
      ],
      error: new Error(MODEL_UNREACHABLE),
    };

    const markup = renderToStaticMarkup(<Chat assistant="WorkBot" id="test" />);

    expect(markup).toContain("How much can I refund?");
    expect(markup).toContain(
      "WorkBot cannot reach its model right now. Try again in a minute.",
    );
    expect(markup).toContain(">Retry<");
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
