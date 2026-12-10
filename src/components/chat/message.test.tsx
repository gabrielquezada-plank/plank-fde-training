import type { UIMessage } from "ai";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Message } from "@/components/chat/message";

const calculator = (part: object) => ({
  type: "tool-calculator",
  toolCallId: "call-1",
  input: { expression: "1234 * 5678" },
  ...part,
});

const assistant = (...parts: object[]) =>
  ({ id: "a1", role: "assistant", parts }) as UIMessage;

describe("Message", () => {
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
