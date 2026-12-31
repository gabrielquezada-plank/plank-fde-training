import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { RequestDetail } from "@/app/requests/[id]/_components/request-detail";
import NewRequestPage from "@/app/requests/new/page";
import { track } from "@/lib/analytics";
import { query } from "@/lib/db";
import { setStatus, submitRequest } from "@/lib/request-actions";
import { createRequest } from "@/lib/requests";

vi.mock("@/lib/auth", async () =>
  (await import("@/lib/fixtures/signed-in")).signedIn(),
);

// Record which funnel events each step sends; analytics.test checks sending.
vi.mock("@/lib/analytics", () => ({
  track: vi.fn(async () => {}),
  Track: ({ event }: { event: string }) => <meta data-track={event} />,
}));
vi.mock("next/cache", async (original) => ({
  ...(await original<typeof import("next/cache")>()),
  refresh: vi.fn(),
}));

const snakeCase = /^[a-z]+(_[a-z]+)*$/;

beforeEach(async () => {
  await query("delete from requests");
  await query("delete from events");
  vi.mocked(track).mockClear();
});

describe("the intake funnel", () => {
  it("the form page renders Track with request_form_viewed", () => {
    expect(renderToStaticMarkup(<NewRequestPage />)).toContain(
      'data-track="request_form_viewed"',
    );
  });

  it("submitting writes request.created with the request's id and team", async () => {
    const data = new FormData();
    for (const [k, v] of Object.entries({
      title: "Badge printer out of labels",
      details: "Since Monday.",
      team: "operations",
      priority: "high",
    }))
      data.set(k, v);
    await expect(submitRequest({}, data)).rejects.toThrow("NEXT_REDIRECT");
    const [{ id }] = await query<{ id: string }>("select id from requests");
    expect(await query("select topic, version, data from events")).toEqual([
      {
        topic: "request.created",
        version: 1,
        data: {
          requestId: id,
          team: "operations",
          priority: "high",
          channel: "form",
          visitor: null,
        },
      },
    ]);
    // The analytics consumer sends it, so the action must not.
    expect(track).not.toHaveBeenCalled();
  });

  it("an invalid submission sends nothing", async () => {
    await submitRequest({}, new FormData());
    expect(track).not.toHaveBeenCalled();
  });

  it("opening a request sends request_viewed", async () => {
    const request = await createRequest({
      title: "Fix the door",
      details: "It sticks.",
      team: "support",
    });
    await RequestDetail({ id: request.id });
    expect(track).toHaveBeenCalledExactlyOnceWith(
      "request_viewed",
      { requestId: request.id, team: "support", status: "open" },
      { pageView: true },
    );
  });

  it("changing the status sends request_status_changed", async () => {
    const request = await createRequest({
      title: "Fix the door",
      details: "It sticks.",
      team: "finance",
    });
    await setStatus(request.id, "done");
    expect(track).toHaveBeenCalledExactlyOnceWith("request_status_changed", {
      requestId: request.id,
      team: "finance",
      status: "done",
      previousStatus: "open",
    });
  });

  it("names every event in snake_case", async () => {
    const request = await createRequest({
      title: "Fix the door",
      details: "It sticks.",
      team: "finance",
    });
    await RequestDetail({ id: request.id });
    await setStatus(request.id, "done");
    for (const [event] of vi.mocked(track).mock.calls) {
      expect(event).toMatch(snakeCase);
    }
    expect("request_form_viewed").toMatch(snakeCase);
  });
});
