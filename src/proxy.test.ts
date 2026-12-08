import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it } from "vitest";

import { createRequest } from "@/lib/requests";
import { config, proxy } from "@/proxy";
import nextConfig from "../next.config";
import { query } from "@/lib/db";

const visit = (path: string) =>
  proxy(new NextRequest(new URL(path, "http://localhost")));

beforeEach(async () => {
  await query("delete from requests");
});

describe("proxy", () => {
  it("runs only on /requests/<id>", () => {
    const matches = (url: string) =>
      unstable_doesMiddlewareMatch({ config, nextConfig, url });
    expect(matches("/requests/abc")).toBe(true);
    expect(matches("/requests")).toBe(false);
    expect(matches("/requests/abc/edit")).toBe(false);
    expect(matches("/admin")).toBe(false);
  });

  it("answers an unknown id with a 404 status", async () => {
    expect((await visit("/requests/not-a-request")).status).toBe(404);
    expect((await visit(`/requests/${crypto.randomUUID()}`)).status).toBe(404);
  });

  it("lets a known id and /requests/new through", async () => {
    const request = await createRequest({
      title: "Fix the door",
      details: "It sticks.",
      team: "support",
    });
    for (const path of [`/requests/${request.id}`, "/requests/new"]) {
      const response = await visit(path);
      expect(response.status).toBe(200);
      expect(response.headers.get("x-middleware-next")).toBe("1");
    }
  });
});
