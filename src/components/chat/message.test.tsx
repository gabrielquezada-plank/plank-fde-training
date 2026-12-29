import type { UIMessage } from "ai";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Message } from "@/components/chat/message";
import { inputLine } from "@/components/chat/tool-call";

const calculator = (part: object) => ({
  type: "tool-calculator",
  toolCallId: "call-1",
  input: { expression: "1234 * 5678" },
  ...part,
});

const assistant = (...parts: object[]) =>
  ({ id: "a1", role: "assistant", parts }) as UIMessage;

describe("Message", () => {
  it("says which other channel a message came by, and nothing for the web", () => {
    const markup = (role: string, metadata?: unknown) =>
      renderToStaticMarkup(
        <Message
          message={
            {
              id: "m1",
              role,
              parts: [{ type: "text", text: "Hi" }],
              metadata,
            } as UIMessage
          }
        />,
      );
    for (const role of ["user", "assistant"]) {
      expect(markup(role, { channel: "whatsapp" })).toContain("via WhatsApp");
      expect(markup(role, { channel: "web" })).not.toContain("via ");
      expect(markup(role, { channel: "fax" })).not.toContain("via ");
      expect(markup(role)).not.toContain("via ");
    }
  });

  it("shows a user message as a bubble", () => {
    const markup = renderToStaticMarkup(
      <Message
        message={{
          id: "u1",
          role: "user",
          parts: [{ type: "text", text: "What is **2 + 2**?" }],
        }}
      />,
    );

    expect(markup).toContain("rounded-2xl");
    // A user's text is shown as typed, not as Markdown.
    expect(markup).toContain("What is **2 + 2**?");
  });

  it("renders an assistant's text as Markdown with highlighted code", () => {
    const markup = renderToStaticMarkup(
      <Message
        message={assistant({
          type: "text",
          text: "It is **7006652**.\n\n```js\nconst x = 1;\n```",
        })}
      />,
    );

    expect(markup).toContain("<strong>7006652</strong>");
    expect(markup).toContain('class="hljs-keyword"');
    expect(markup).toContain("Copy");
  });

  it("shows a running tool call with its input, open", () => {
    const markup = renderToStaticMarkup(
      <Message message={assistant(calculator({ state: "input-available" }))} />,
    );

    expect(markup).toContain("calculator");
    expect(markup).toContain("Running");
    expect(markup).toContain("1234 * 5678");
    expect(markup).toMatch(/<details[^>]* open=""/);
    expect(markup).not.toContain("Result");
  });

  it("shows a finished tool call with its result, collapsed", () => {
    const markup = renderToStaticMarkup(
      <Message
        message={assistant(
          calculator({ state: "output-available", output: "7006652" }),
          { type: "text", text: "The answer is 7006652." },
        )}
      />,
    );

    expect(markup).toContain("Done");
    expect(markup).toContain("Result");
    expect(markup).toContain("7006652");
    expect(markup).not.toMatch(/<details[^>]* open=""/);
    // The tool panel comes before the answer, in the order the parts arrived.
    expect(markup.indexOf("calculator")).toBeLessThan(
      markup.indexOf("The answer is"),
    );
  });

  it("shows where a finished tool looked in its collapsed summary", () => {
    const markup = renderToStaticMarkup(
      <Message
        message={assistant(
          {
            type: "tool-cat",
            toolCallId: "call-2",
            state: "output-available",
            input: {
              path: "policies/customer-refunds#what-agents-can-approve",
            },
            output: "Customer refunds",
          },
          {
            type: "tool-grep",
            toolCallId: "call-3",
            state: "output-available",
            input: { pattern: "damage", path: "faq" },
            output: "faq/damaged-item#introduction:1: ...",
          },
        )}
      />,
    );

    const summaries = [
      ...markup.matchAll(/<summary[^>]*>([\s\S]*?)<\/summary>/g),
    ].map((m) => m[1]);
    expect(summaries[0]).toContain(
      "policies/customer-refunds#what-agents-can-approve",
    );
    expect(summaries[1]).toContain("damage faq");
  });

  it("shows a failed tool call with its error", () => {
    const markup = renderToStaticMarkup(
      <Message
        message={assistant(
          calculator({
            state: "output-error",
            errorText: "Cannot divide by zero.",
          }),
        )}
      />,
    );

    expect(markup).toContain("Failed");
    expect(markup).toContain("Cannot divide by zero.");
  });
});

describe("inputLine", () => {
  it("joins an input's text and number values, skipping empty ones", () => {
    expect(inputLine({ query: "refund limit" })).toBe("refund limit");
    expect(inputLine({ pattern: "\\$200", path: "" })).toBe("\\$200");
    expect(inputLine({ path: "" })).toBe("");
    expect(inputLine({ expression: "2 + 2", nested: { a: 1 } })).toBe("2 + 2");
    expect(inputLine(undefined)).toBe("");
  });
});
