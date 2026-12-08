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
  it("runs on pages, but not on /api, /_next or the site icon", () => {
    const matches = (url: string) =>
      unstable_doesMiddlewareMatch({ config, nextConfig, url });
    for (const url of ["/", "/requests", "/requests/abc", "/admin/settings"]) {
      expect(matches(url)).toBe(true);
    }
    for (const url of [
      "/api/health",
      "/api/requests",
      "/_next/static/chunks/app.js",
      "/_next/image",
      "/favicon.ico",
      "/icon.svg",
    ]) {
      expect(matches(url)).toBe(false);
    }
  });

  it("gives a new visitor a visitor cookie holding a UUID", async () => {
    const response = await visit("/requests");
    const cookie = response.cookies.get("visitor");
    expect(cookie?.value).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(cookie).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      path: "/",
    });
    // The page rendering this first visit sees the same id.
    expect(response.headers.get("x-middleware-request-cookie")).toContain(
      `visitor=${cookie?.value}`,
    );
  });

  it("tells the page the request's method, overwriting a client's value", async () => {
    const get = await proxy(
      new NextRequest(new URL("/requests", "http://localhost"), {
        headers: { "x-workbot-method": "POST" },
      }),
    );
    expect(get.headers.get("x-middleware-request-x-workbot-method")).toBe(
      "GET",
    );
    const post = await proxy(
      new NextRequest(new URL("/requests", "http://localhost"), {
        method: "POST",
      }),
    );
    expect(post.headers.get("x-middleware-request-x-workbot-method")).toBe(
      "POST",
    );
  });

  it("keeps a returning visitor's cookie", async () => {
    const request = new NextRequest(new URL("/requests", "http://localhost"));
    request.cookies.set("visitor", "returning-visitor");
    const response = await proxy(request);
    expect(response.cookies.get("visitor")).toBeUndefined();
  });

  it("gives a visitor a cookie even on a 404", async () => {
    const response = await visit("/requests/not-a-request");
    expect(response.status).toBe(404);
    expect(response.cookies.get("visitor")?.value).toBeTruthy();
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
      expect(response.headers.get("x-middleware-rewrite")).toBeNull();
    }
  });
});
