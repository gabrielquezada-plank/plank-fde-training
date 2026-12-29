import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { CodeCard } from "@/components/link-code";
import type { Numbers } from "@/lib/channel-model";

const card = (numbers: Numbers) =>
  renderToStaticMarkup(
    <CodeCard code="ABCD2345" numbers={numbers} onClose={() => {}}>
      Send this.
    </CodeCard>,
  );

describe("CodeCard", () => {
  it("shows the text to send, and a link for each number with it typed in", () => {
    const markup = card({ whatsapp: "+15105550100", sms: "+15105550101" });
    expect(markup).toContain(">link ABCD2345<");
    expect(markup).toContain(
      'href="https://wa.me/15105550100?text=link%20ABCD2345"',
    );
    expect(markup).toContain(
      'href="sms:+15105550101?&amp;body=link%20ABCD2345"',
    );
  });

  it("shows no link without a number", () => {
    const markup = card({});
    expect(markup).toContain(">link ABCD2345<");
    expect(markup).not.toContain("<a ");
  });
});
