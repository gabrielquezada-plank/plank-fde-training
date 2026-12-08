import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";

import { RequestDetail } from "@/app/requests/[id]/_components/request-detail";
import { createRequest } from "@/lib/requests";

// RequestDetail is an async Server Component: await it, then render its JSX.
const render = async (id: string) =>
  renderToStaticMarkup(await RequestDetail({ id }));

beforeEach(() => {
  delete (globalThis as Record<symbol, unknown>)[
    Symbol.for("workbot.requests")
  ];
});

describe("RequestDetail", () => {
  it("shows the request's title, details and created time in full", async () => {
    const request = await createRequest({
      title: "Fix the meeting room door",
      details: "It sticks.\nPlease check the hinge.",
      team: "operations",
    });
    const html = await render(request.id);

    expect(html).toMatch(/<h1[^>]*>Fix the meeting room door<\/h1>/);
    expect(html).toContain("It sticks.\nPlease check the hinge.");
    const when = new Date(request.createdAt);
    const fullDate = when.toLocaleDateString("en-US", {
      dateStyle: "full",
      timeZone: "UTC",
    });
    expect(html).toContain(`<time dateTime="${request.createdAt}">`);
    expect(html).toContain(fullDate);
    expect(html).toMatch(/\d{1,2}:\d{2}:\d{2} [AP]M UTC<\/time>/);
  });

  it("shows team, priority and status as badges", async () => {
    const request = await createRequest({
      title: "Refund a duplicate invoice",
      details: "Charged twice.",
      team: "finance",
      priority: "high",
    });
    const html = await render(request.id);

    expect(html).toMatch(/data-slot="badge"[^>]*>Finance</);
    expect(html).toMatch(/data-slot="badge"[^>]*>High</);
    expect(html).toMatch(/data-slot="badge"[^>]*>Open</);
  });

  it("shows a status button for each status other than the current one", async () => {
    const request = await createRequest({
      title: "Order new chairs",
      details: "Six of them.",
      team: "operations",
    });
    const html = await render(request.id);

    expect(html).toMatch(/<button[^>]*value="in_progress"[^>]*>In Progress</);
    expect(html).toMatch(/<button[^>]*value="done"[^>]*>Done</);
    expect(html).not.toMatch(/<button[^>]*value="open"/);
  });

  it("throws the 404 not-found interrupt for an unknown id", async () => {
    await expect(render("not-a-request")).rejects.toMatchObject({
      digest: "NEXT_HTTP_ERROR_FALLBACK;404",
    });
  });
});
