import { describe, expect, it } from "vitest";

import { cut, render } from "@/lib/channel-format";

const REPLY = `## Returns

You have **30 days**, or _more_ with [a receipt](https://example.com/r?a=1&b=2). See https://example.com/faq.

1. Pack it
2. Send it
   - by **freight**

| Size | Price |
| --- | --- |
| Small | $5 |
| Large | $9 |

\`\`\`
RMA-1
\`\`\`

> Keep \`RMA-1\` – it’s yours… ✅`;

describe("render", () => {
  it("gives SMS plain words in the basic alphabet, with the links' addresses", () => {
    const sms = render("sms", REPLY);
    expect(sms).toBe(`Returns

You have 30 days, or more with a receipt (https://example.com/r?a=1&b=2). See https://example.com/faq.

1. Pack it
2. Send it
  - by freight

Size: Small; Price: $5
Size: Large; Price: $9

RMA-1

Keep RMA-1 - it's yours...`);
    // 160 characters a segment needs every one of them basic.
    expect(sms).toMatch(/^[\x20-\x7e\n]+$/);
  });

  it("gives WhatsApp its own marks", () => {
    expect(render("whatsapp", REPLY)).toBe(`*Returns*

You have *30 days*, or _more_ with a receipt (https://example.com/r?a=1&b=2). See https://example.com/faq.

1. Pack it
2. Send it
  - by *freight*

Size: Small; Price: $5
Size: Large; Price: $9

\`\`\`RMA-1\`\`\`

Keep \`RMA-1\` – it’s yours… ✅`);
  });

  it("keeps plain text, an accent, a file name and a document's path as they are", () => {
    for (const text of [
      "Yes.\nSee (faq/returns).",
      "José's snake_case_name.txt costs $5 * 2",
    ]) {
      expect(render("sms", text)).toBe(text);
      expect(render("whatsapp", text)).toBe(text);
    }
    expect(render("sms", "[Returning an item](faq/returns)")).toBe(
      "Returning an item (faq/returns)",
    );
  });

  it("never comes out empty", () => {
    expect(render("sms", "👍")).toBe("👍");
    expect(render("whatsapp", "---")).toBe("---");
  });

  it.each(["sms", "whatsapp"] as const)(
    "cuts at a word within the 1,600 characters %s takes, and says so",
    (channel) => {
      const shown = render(channel, "freight ".repeat(300));
      expect(shown.length).toBeLessThanOrEqual(1600);
      expect(shown).toMatch(/freight\.\.\. \(cut to fit\)$/);
    },
  );
});

describe("cut", () => {
  it("keeps what fits, and cuts one long word where it must", () => {
    expect(cut("a".repeat(50), 50)).toHaveLength(50);
    expect(cut("a".repeat(51), 50)).toHaveLength(50);
  });
});
