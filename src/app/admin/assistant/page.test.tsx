import { prerender } from "react-dom/static";
import { describe, expect, it, vi } from "vitest";

import AssistantPage from "@/app/admin/assistant/page";

vi.mock("@/lib/auth", async () =>
  (await import("@/lib/fixtures/signed-in")).signedIn("viewer"),
);

describe("/admin/assistant", () => {
  it("shows the chat in a fixed-height panel under an Assistant title", async () => {
    // The chat waits for the user, so the static markup alone has none.
    const { prelude } = await prerender(<AssistantPage />);
    const html = await new Response(prelude).text();

    expect(html).toMatch(/<h1[^>]*>Assistant<\/h1>/);
    expect(html).toContain("h-[32rem]");
    expect(html).toContain('placeholder="Message WorkBot"');
  });
});
