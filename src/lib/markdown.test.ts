import { describe, expect, it } from "vitest";

import { parseInline, parseMarkdown } from "@/lib/markdown";

describe("parseMarkdown", () => {
  it("splits headings, paragraphs and lists into blocks", () => {
    const blocks = parseMarkdown(`Intro line one
line two.

## Steps

1. First
2. Second

- A bullet
  that wraps
`);
    expect(blocks).toEqual([
      {
        type: "paragraph",
        children: [{ type: "text", text: "Intro line one line two." }],
      },
      {
        type: "heading",
        level: 2,
        children: [{ type: "text", text: "Steps" }],
      },
      {
        type: "list",
        ordered: true,
        items: [
          [{ type: "text", text: "First" }],
          [{ type: "text", text: "Second" }],
        ],
      },
      {
        type: "list",
        ordered: false,
        items: [[{ type: "text", text: "A bullet that wraps" }]],
      },
    ]);
  });
});

describe("parseInline", () => {
  it("reads bold, italic, code and links", () => {
    expect(parseInline("a **b** *c* `d` [e](/policies)")).toEqual([
      { type: "text", text: "a " },
      { type: "strong", children: [{ type: "text", text: "b" }] },
      { type: "text", text: " " },
      { type: "em", children: [{ type: "text", text: "c" }] },
      { type: "text", text: " " },
      { type: "code", text: "d" },
      { type: "text", text: " " },
      {
        type: "link",
        href: "/policies",
        children: [{ type: "text", text: "e" }],
      },
    ]);
  });

  it("drops links that aren't internal, https or mailto, keeping their text", () => {
    expect(parseInline("[click](javascript:void)")).toEqual([
      { type: "text", text: "click" },
    ]);
  });
});
