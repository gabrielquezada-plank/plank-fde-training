import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({
  POSTHOG_KEY: "phc_test" as string | undefined,
  POSTHOG_HOST: "https://us.i.posthog.com",
}));
const visitor = vi.hoisted(() => ({
  value: "5f0c2a1e-0000-4000-8000-000000000001" as string | undefined,
}));
const method = vi.hoisted(() => ({ value: "GET" as string | undefined }));

vi.mock("@/lib/env", () => env);
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) =>
      name === "visitor" && visitor.value
        ? { value: visitor.value }
        : undefined,
  })),
  headers: vi.fn(async () => ({
    get: (name: string) =>
      name === "x-workbot-method" ? (method.value ?? null) : null,
  })),
}));
// after() runs its callback once the response is sent; here, straight away.
const pending: Promise<unknown>[] = [];
vi.mock("next/server", () => ({
  after: (callback: () => Promise<unknown>) => pending.push(callback()),
}));

const { cookies } = await import("next/headers");
const { Track, track } = await import("@/lib/analytics");

const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));

beforeEach(() => {
  env.POSTHOG_KEY = "phc_test";
  visitor.value = "5f0c2a1e-0000-4000-8000-000000000001";
  method.value = "GET";
  pending.length = 0;
  fetchMock.mockClear();
  vi.mocked(cookies).mockClear();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const sent = () =>
  (fetchMock.mock.calls as unknown as [string, RequestInit][]).map(
    ([url, init]) => ({ url, body: JSON.parse(String(init.body)) }),
  );

describe("track", () => {
  it("posts the event to PostHog as the visitor in the cookie", async () => {
    await track("request_submitted", { requestId: "r1", team: "support" });
    await Promise.all(pending);
    expect(sent()).toEqual([
      {
        url: "https://us.i.posthog.com/i/v0/e/",
        body: {
          api_key: "phc_test",
          event: "request_submitted",
          distinct_id: "5f0c2a1e-0000-4000-8000-000000000001",
          properties: { requestId: "r1", team: "support" },
          timestamp: expect.any(String),
        },
      },
    ]);
  });

  it("sends nothing, and reads no cookie, without POSTHOG_KEY", async () => {
    env.POSTHOG_KEY = undefined;
    await track("request_submitted");
    expect(pending).toEqual([]);
    expect(cookies).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("falls back to anonymous without a visitor cookie", async () => {
    visitor.value = undefined;
    await track("request_viewed");
    await Promise.all(pending);
    expect(sent()[0].body.distinct_id).toBe("anonymous");
  });

  it("never throws when PostHog is unreachable", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    await track("request_viewed");
    await expect(Promise.all(pending)).resolves.toBeDefined();
  });
});

describe("track for a page view", () => {
  it("sends on a visit", async () => {
    await track("request_viewed", {}, { pageView: true });
    await Promise.all(pending);
    expect(sent().map((e) => e.body.event)).toEqual(["request_viewed"]);
  });

  it("skips the re-render that answers a Server Action", async () => {
    method.value = "POST";
    await track("request_viewed", {}, { pageView: true });
    expect(pending).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("still sends other events during a Server Action", async () => {
    method.value = "POST";
    await track("request_status_changed");
    await Promise.all(pending);
    expect(sent().map((e) => e.body.event)).toEqual(["request_status_changed"]);
  });
});

describe("Track", () => {
  it("sends a page-view event when rendered", async () => {
    // The Suspense boundary renders its async child on the server.
    const { renderToReadableStream } = await import("react-dom/server");
    const stream = await renderToReadableStream(
      <Track event="request_form_viewed" />,
    );
    await stream.allReady;
    const html = await new Response(stream).text();
    expect(html.replace(/<[^>]*>/g, "")).toBe("");
    await Promise.all(pending);
    expect(sent().map((e) => e.body.event)).toEqual(["request_form_viewed"]);
  });
});
