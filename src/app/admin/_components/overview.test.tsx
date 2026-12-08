import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";

import { Overview } from "@/app/admin/_components/overview";
import { createRequest, listRequests } from "@/lib/requests";

// Overview is an async Server Component: await it, then render its JSX.
const render = async () => renderToStaticMarkup(await Overview());

// The count shown on the card for one status.
const count = (html: string, label: string) =>
  html.match(new RegExp(`>${label}</div>[\\s\\S]*?<p[^>]*>(\\d+)</p>`))?.[1];

const file = (title: string) =>
  createRequest({ title, details: "Details.", team: "support" });

beforeEach(() => {
  delete (globalThis as Record<symbol, unknown>)[
    Symbol.for("workbot.requests")
  ];
});

describe("Overview", () => {
  it("shows 0 on every card and an empty state with no requests", async () => {
    const html = await render();

    expect(count(html, "Open")).toBe("0");
    expect(count(html, "In Progress")).toBe("0");
    expect(count(html, "Done")).toBe("0");
    expect(html).toContain("No requests yet");
    expect(html).not.toContain("<table");
  });

  it("counts the requests in each status", async () => {
    await file("One");
    await file("Two");
    // Status changes arrive in WB-13. listRequests copies the list but not
    // the requests in it, so this updates the stored request.
    const [latest] = await listRequests();
    latest.status = "done";
    const html = await render();

    expect(count(html, "Open")).toBe("1");
    expect(count(html, "In Progress")).toBe("0");
    expect(count(html, "Done")).toBe("1");
  });

  it("lists only the 5 latest requests, newest first", async () => {
    for (let n = 1; n <= 7; n++) await file(`Request ${n}`);
    const html = await render();

    const titles = [...html.matchAll(/>(Request \d)</g)].map(([, t]) => t);
    expect(titles).toEqual([
      "Request 7",
      "Request 6",
      "Request 5",
      "Request 4",
      "Request 3",
    ]);
    expect(html).not.toContain("No requests yet");
    expect(html).toMatch(/href="\/requests"[^>]*>All requests</);
  });
});
