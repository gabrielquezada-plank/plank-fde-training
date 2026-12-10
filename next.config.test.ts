import { describe, expect, it } from "vitest";

import nextConfig from "./next.config";

describe("next.config redirects", () => {
  it("leaves /settings to the person's own settings page", async () => {
    const redirects = (await nextConfig.redirects?.()) ?? [];
    expect(redirects.some((r) => r.source === "/settings")).toBe(false);
  });
});
