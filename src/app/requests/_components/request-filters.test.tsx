import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";

import { RequestFilters } from "@/app/requests/_components/request-filters";
import { RequestList } from "@/app/requests/_components/request-list";
import type { SearchParams } from "@/lib/request-filters";
import { createRequest, setRequestStatus } from "@/lib/requests";

// Both are async Server Components: await them, then render their JSX.
const renderFilters = async (query: SearchParams = {}) =>
  renderToStaticMarkup(
    await RequestFilters({ searchParams: Promise.resolve(query) }),
  );
const renderList = async (query: SearchParams = {}) =>
  renderToStaticMarkup(
    await RequestList({ searchParams: Promise.resolve(query) }),
  );

/** Each link's text and href, in the order they render. */
const links = (html: string) =>
  [...html.matchAll(/<a [^>]*href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map(
    ([, href, text]) => [text, href.replaceAll("&amp;", "&")],
  );

/** The text of the links marked as the current filter. */
const active = (html: string) =>
  [...html.matchAll(/<a [^>]*aria-current="page"[^>]*>([^<]*)<\/a>/g)].map(
    ([, text]) => text,
  );

beforeEach(() => {
  delete (globalThis as Record<symbol, unknown>)[
    Symbol.for("workbot.requests")
  ];
});

describe("RequestFilters", () => {
  it("shows a row of team links and a row of status links, each starting with All", async () => {
    const html = await renderFilters();

    expect(html).toContain('<ul aria-label="Team"');
    expect(html).toContain('<ul aria-label="Status"');
    expect(links(html).map(([text]) => text)).toEqual([
      "All",
      "Operations",
      "Support",
      "Finance",
      "All",
      "Open",
      "In Progress",
      "Done",
    ]);
  });

  it("links each option to /requests with its team and the current status kept", async () => {
    const html = await renderFilters({ team: "support", status: "open" });

    expect(links(html)).toEqual([
      ["All", "/requests?status=open"],
      ["Operations", "/requests?team=operations&status=open"],
      ["Support", "/requests?team=support&status=open"],
      ["Finance", "/requests?team=finance&status=open"],
      ["All", "/requests?team=support"],
      ["Open", "/requests?team=support&status=open"],
      ["In Progress", "/requests?team=support&status=in_progress"],
      ["Done", "/requests?team=support&status=done"],
    ]);
  });

  it("highlights the active team and status links", async () => {
    const html = await renderFilters({ team: "finance", status: "done" });

    expect(active(html)).toEqual(["Finance", "Done"]);
  });

  it("highlights both All links with no filters or with invalid values", async () => {
    expect(active(await renderFilters())).toEqual(["All", "All"]);
    expect(
      active(await renderFilters({ team: "design", status: "closed" })),
    ).toEqual(["All", "All"]);
  });
});

describe("RequestList with filters", () => {
  beforeEach(async () => {
    await createRequest({
      title: "Renew the parking permits",
      details: "They expire Friday.",
      team: "operations",
    });
    await createRequest({
      title: "Refund a duplicate invoice",
      details: "Charged twice.",
      team: "finance",
    });
  });

  it("lists only the requests that match the team and status in the URL", async () => {
    const html = await renderList({ team: "finance", status: "open" });

    expect(html).toContain("Refund a duplicate invoice");
    expect(html).not.toContain("Renew the parking permits");
  });

  it("links each filtered title to its detail page", async () => {
    const request = await createRequest({
      title: "Order new desks",
      details: "Two standing desks.",
      team: "finance",
    });
    await setRequestStatus(request.id, "done");
    const html = await renderList({ team: "finance", status: "done" });

    expect(html).toMatch(
      new RegExp(
        `<a[^>]*href="/requests/${request.id}"[^>]*>Order new desks</a>`,
      ),
    );
    expect(html).not.toContain("Refund a duplicate invoice");
  });

  it("shows the same list for the same URL, so a filtered view can be shared", async () => {
    const query = { team: "operations" };

    expect(await renderList(query)).toBe(await renderList(query));
    expect(await renderList(query)).toContain("Renew the parking permits");
  });

  it("shows the unfiltered list for unknown or invalid values", async () => {
    const html = await renderList({ team: "design", status: ["open", "done"] });

    expect(html).toContain("Refund a duplicate invoice");
    expect(html).toContain("Renew the parking permits");
  });

  it("says nothing matches, with a link to every request, when the filters match none", async () => {
    const html = await renderList({ status: "done" });

    expect(html).toContain("No matching requests");
    expect(html).toContain('href="/requests"');
    expect(html).not.toContain("<table");
    expect(html).not.toContain("No requests yet");
  });
});
