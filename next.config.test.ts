import { describe, expect, it } from "vitest";

import nextConfig from "./next.config";

describe("next.config redirects", () => {
  it("sends /settings to /admin/settings permanently", async () => {
    expect(await nextConfig.redirects?.()).toContainEqual({
      source: "/settings",
      destination: "/admin/settings",
      permanent: true,
    });
  });
});
