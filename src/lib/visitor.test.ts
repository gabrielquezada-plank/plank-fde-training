import { beforeEach, describe, expect, it, vi } from "vitest";

const jar = vi.hoisted(() => ({ cookies: {} as Record<string, string> }));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name in jar.cookies ? { name, value: jar.cookies[name] } : undefined,
  }),
}));

const { VISITOR_COOKIE, visitorId } = await import("@/lib/visitor");

beforeEach(() => {
  jar.cookies = {};
});

describe("visitorId", () => {
  it("is nobody for a value the proxy never sets, such as a user's key", async () => {
    jar.cookies[VISITOR_COOKIE] = "user:5f0c2a1e-0000-4000-8000-000000000001";
    expect(await visitorId()).toBeUndefined();
  });

  it("returns the visitor cookie's value", async () => {
    jar.cookies[VISITOR_COOKIE] = "5f0c2a1e-0000-4000-8000-000000000001";
    expect(await visitorId()).toBe("5f0c2a1e-0000-4000-8000-000000000001");
  });

  it("returns undefined without the cookie, as for an API call, never a shared id", async () => {
    jar.cookies.other = "x";
    expect(await visitorId()).toBeUndefined();
  });

  it("treats an empty cookie as no visitor", async () => {
    jar.cookies[VISITOR_COOKIE] = "";
    expect(await visitorId()).toBeUndefined();
  });

  it("names the cookie the proxy sets", () => {
    expect(VISITOR_COOKIE).toBe("visitor");
  });
});
