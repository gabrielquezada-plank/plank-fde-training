import { refresh } from "next/cache";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AdminRequests } from "@/app/admin/requests/_components/admin-requests";
import { RequestTable } from "@/components/request-table";
import { track } from "@/lib/analytics";
import { query } from "@/lib/db";
import { removeRequest } from "@/lib/request-actions";
import { createRequest, deleteRequest, listRequests } from "@/lib/requests";

vi.mock("@/lib/auth", async () =>
  (await import("@/lib/fixtures/signed-in")).signedIn(),
);

vi.mock("@/lib/analytics", () => ({ track: vi.fn(async () => {}) }));
// refresh() only works inside a real Server Action; record the call instead.
vi.mock("next/cache", async (original) => ({
  ...(await original<typeof import("next/cache")>()),
  refresh: vi.fn(),
}));

const UNKNOWN = "00000000-0000-4000-8000-000000000000";
const file = (title: string) =>
  createRequest({ title, details: "Details.", team: "finance" });

beforeEach(async () => {
  await query("delete from requests");
  vi.mocked(track).mockClear();
  vi.mocked(refresh).mockClear();
});

describe("deleteRequest", () => {
  it("deletes the request for good and returns it", async () => {
    const kept = await file("Keep me");
    const gone = await file("Delete me");

    expect((await deleteRequest(gone.id))?.id).toBe(gone.id);
    expect((await listRequests()).map((r) => r.id)).toEqual([kept.id]);
    expect(await deleteRequest(gone.id)).toBeUndefined();
  });

  it("deletes nothing for an unknown id or one that isn't a UUID", async () => {
    await file("Still here");
    expect(await deleteRequest(UNKNOWN)).toBeUndefined();
    expect(await deleteRequest("1 or 1=1")).toBeUndefined();
    expect(await listRequests()).toHaveLength(1);
  });
});

describe("removeRequest", () => {
  it("deletes, sends request_deleted with the id, team and status, and refreshes", async () => {
    const request = await file("Old invoice");
    await removeRequest(request.id);

    expect(await listRequests()).toEqual([]);
    expect(track).toHaveBeenCalledExactlyOnceWith("request_deleted", {
      requestId: request.id,
      team: "finance",
      status: "open",
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it.each([UNKNOWN, "not-a-uuid", 42, undefined])(
    "changes nothing and sends nothing for %s",
    async (id) => {
      await file("Still here");
      await removeRequest(id);
      expect(await listRequests()).toHaveLength(1);
      expect(track).not.toHaveBeenCalled();
      expect(refresh).not.toHaveBeenCalled();
    },
  );
});

describe("the admin request list", () => {
  it("shows every request with a Delete button", async () => {
    await file("Old invoice");
    await file("Broken chair");
    const html = renderToStaticMarkup(await AdminRequests());

    expect(html).toContain("Old invoice");
    expect(html).toContain("Broken chair");
    expect(html.match(/aria-label="Delete [^"]+"/g)).toEqual([
      'aria-label="Delete Broken chair"',
      'aria-label="Delete Old invoice"',
    ]);
  });

  it("says so when there is nothing to manage", async () => {
    expect(renderToStaticMarkup(await AdminRequests())).toContain(
      "No requests to manage.",
    );
  });

  it("the public table has no Delete button", async () => {
    await file("Old invoice");
    const html = renderToStaticMarkup(
      <RequestTable requests={await listRequests()} />,
    );
    expect(html).toContain("Old invoice");
    expect(html).not.toContain("Delete");
  });
});
