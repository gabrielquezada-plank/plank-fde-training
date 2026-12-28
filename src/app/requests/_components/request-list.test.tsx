import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { RequestList } from "@/app/requests/_components/request-list";
import { createRequest } from "@/lib/requests";
import { query } from "@/lib/db";

vi.mock("@/lib/auth", async () =>
  (await import("@/lib/fixtures/signed-in")).signedIn(),
);

// RequestList is an async Server Component: await it, then render its JSX.
const render = async () => renderToStaticMarkup(await RequestList());

beforeEach(async () => {
  await query("delete from requests");
});

describe("RequestList", () => {
  it("shows an empty state with a link to the form when there are no requests", async () => {
    const html = await render();

    expect(html).toContain("No requests yet");
    expect(html).toContain('href="/requests/new"');
    expect(html).not.toContain("<table");
  });

  it("lists each request with its title, team, and priority and status badges, newest first", async () => {
    await createRequest({
      title: "Renew the parking permits",
      details: "They expire Friday.",
      team: "operations",
      priority: "low",
    });
    await createRequest({
      title: "Refund a duplicate invoice",
      details: "Charged twice.",
      team: "finance",
      priority: "high",
    });
    const html = await render();

    expect(html).toContain("<table");
    // Each header links to sorting by its column; Created is newest first.
    for (const [header, href] of [
      ["Request", "/requests?sort=title&amp;dir=asc"],
      ["Team", "/requests?sort=team&amp;dir=asc"],
      ["Priority", "/requests?sort=priority&amp;dir=desc"],
      ["Status", "/requests?sort=status&amp;dir=asc"],
      ["Created", "/requests?sort=created&amp;dir=asc"],
    ]) {
      expect(html).toMatch(
        new RegExp(
          `<th[^>]*><a[^>]*href="${href.replace("?", "\\?")}"[^>]*>${header}`,
        ),
      );
    }
    expect(html).toMatch(/<th[^>]*aria-sort="descending"[^>]*><a[^>]*>Created/);
    expect(html.indexOf("Refund a duplicate invoice")).toBeLessThan(
      html.indexOf("Renew the parking permits"),
    );
    expect(html).toContain(">Finance<");
    expect(html).toContain(">Operations<");
    expect(html).toMatch(/data-priority="high"[^>]*>(?:<[^>]+>)*High</);
    expect(html).toMatch(/data-priority="low"[^>]*>(?:<[^>]+>)*Low</);
    expect(
      html.match(/data-status="open"[^>]*>(?:<[^>]+>)*Open</g),
    ).toHaveLength(2);
    expect(html).not.toContain("No requests yet");
  });

  it("links each title to its detail page", async () => {
    const request = await createRequest({
      title: "Renew the parking permits",
      details: "They expire Friday.",
      team: "operations",
    });
    const html = await render();

    expect(html).toMatch(
      new RegExp(
        `<a[^>]*href="/requests/${request.id}"[^>]*>Renew the parking permits</a>`,
      ),
    );
  });
});
