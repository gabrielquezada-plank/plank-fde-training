import { beforeEach, describe, expect, it, vi } from "vitest";

import { query } from "@/lib/db";
import { callerKey, hit, rateLimited } from "@/lib/rate-limit";

beforeEach(async () => {
  await query("delete from rate_limits");
});

const at = (iso: string) => new Date(iso);

describe("hit", () => {
  it("allows the limit, then refuses with the seconds to the next window", async () => {
    const now = at("2026-12-10T10:15:00Z");
    for (let i = 1; i <= 3; i++) {
      expect(await hit("visitor:a", 3, now)).toMatchObject({
        allowed: true,
        count: i,
      });
    }
    expect(await hit("visitor:a", 3, now)).toEqual({
      allowed: false,
      count: 4,
      retryAfter: 45 * 60,
    });
  });

  it("resets in the next hour's window", async () => {
    for (let i = 0; i < 3; i++)
      await hit("visitor:a", 2, at("2026-12-10T10:59:00Z"));
    expect(await hit("visitor:a", 2, at("2026-12-10T11:00:00Z"))).toMatchObject(
      {
        allowed: true,
        count: 1,
      },
    );
  });

  it("counts a shorter window, such as 5 minutes, on its own", async () => {
    const per = 5 * 60 * 1000;
    for (let i = 0; i < 2; i++)
      await hit("chat:visitor:a", 2, at("2026-12-10T10:01:00Z"), per);
    expect(
      await hit("chat:visitor:a", 2, at("2026-12-10T10:04:30Z"), per),
    ).toEqual({ allowed: false, count: 3, retryAfter: 30 });
    // The next 5 minutes start again.
    expect(
      await hit("chat:visitor:a", 2, at("2026-12-10T10:05:00Z"), per),
    ).toMatchObject({ allowed: true, count: 1 });
  });

  it("counts each caller apart", async () => {
    const now = at("2026-12-10T10:00:00Z");
    await hit("visitor:a", 1, now);
    expect((await hit("visitor:a", 1, now)).allowed).toBe(false);
    expect((await hit("visitor:b", 1, now)).allowed).toBe(true);
  });

  it("counts requests sent at once exactly", async () => {
    const now = at("2026-12-10T10:00:00Z");
    const hits = await Promise.all(
      Array.from({ length: 10 }, () => hit("ip:1.2.3.4", 5, now)),
    );
    expect(hits.filter((h) => h.allowed)).toHaveLength(5);
    expect(hits.map((h) => h.count).sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ]);
  });

  it("clears windows older than a day", async () => {
    await hit("visitor:a", 5, at("2026-12-08T10:00:00Z"));
    await hit("visitor:b", 5, at("2026-12-10T10:00:00Z"));
    const rows = await query<{ key: string }>("select key from rate_limits");
    expect(rows.map((r) => r.key)).toEqual(["visitor:b"]);
  });
});

describe("callerKey", () => {
  const request = (headers: Record<string, string>) =>
    new Request("http://localhost/api/chat", { headers });

  it("is the visitor cookie when there is one", async () => {
    expect(
      await callerKey(
        request({
          cookie: "theme=dark; visitor=5f0c2a1e-0000-4000-8000-000000000001",
          "x-forwarded-for": "1.2.3.4",
        }),
      ),
    ).toBe("visitor:5f0c2a1e-0000-4000-8000-000000000001");
  });

  it("falls back to the first forwarded IP without a cookie", async () => {
    expect(
      await callerKey(request({ "x-forwarded-for": "1.2.3.4, 10.0.0.1" })),
    ).toBe("ip:1.2.3.4");
  });

  it("shares one key when there is neither", async () => {
    expect(await callerKey(request({}))).toBe("ip:unknown");
  });
});

describe("rateLimited", () => {
  it("answers 429 with Retry-After once the caller is over the limit", async () => {
    vi.resetModules();
    vi.stubEnv("RATE_LIMIT_PER_HOUR", "1");
    const { rateLimited } = await import("@/lib/rate-limit");
    const request = () =>
      new Request("http://localhost/api/chat", {
        headers: { "x-forwarded-for": "5.6.7.8" },
      });

    expect(await rateLimited(request())).toBeUndefined();
    const refused = await rateLimited(request());
    expect(refused?.status).toBe(429);
    expect(Number(refused?.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(await refused?.json()).toEqual({
      error:
        "Too many requests. You have reached this hour's limit; try again later.",
    });
    vi.unstubAllEnvs();
  });

  it("names the 5-minute window in the 429 of CHAT_BURST", async () => {
    vi.resetModules();
    vi.stubEnv("RATE_LIMIT_PER_HOUR", "1");
    const { rateLimited, CHAT_BURST } = await import("@/lib/rate-limit");
    const request = () =>
      new Request("http://localhost/api/chat", {
        headers: { "x-forwarded-for": "7.7.7.7" },
      });

    for (let i = 0; i < CHAT_BURST.limit; i++)
      expect(await rateLimited(request(), CHAT_BURST)).toBeUndefined();
    const refused = await rateLimited(request(), CHAT_BURST);
    expect(refused?.status).toBe(429);
    expect(Number(refused?.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(Number.isInteger(Number(refused?.headers.get("Retry-After")))).toBe(
      true,
    );
    expect(await refused?.json()).toEqual({
      error:
        "Too many requests. You have reached the limit of 20 messages per 5 minutes; try again in a few minutes.",
    });
    vi.unstubAllEnvs();
  });

  it("counts a limit of its own apart from the hourly one", async () => {
    const request = () =>
      new Request("http://localhost/api/chat", {
        headers: { "x-forwarded-for": "9.9.9.9" },
      });
    const burst = { scope: "chat", limit: 2, per: 5 * 60 * 1000 };

    expect(await rateLimited(request(), burst)).toBeUndefined();
    expect(await rateLimited(request(), burst)).toBeUndefined();
    expect((await rateLimited(request(), burst))?.status).toBe(429);
    // The hourly count is untouched.
    expect(await rateLimited(request())).toBeUndefined();
    const keys = await query<{ key: string }>(
      "select key from rate_limits order by key",
    );
    expect(keys.map((k) => k.key)).toEqual(["chat:ip:9.9.9.9", "ip:9.9.9.9"]);
  });
});
