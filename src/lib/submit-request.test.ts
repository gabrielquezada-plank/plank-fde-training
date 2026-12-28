import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/requests/route";
import { query } from "@/lib/db";
import { listRequests } from "@/lib/requests";
import { submitRequest } from "@/lib/submit-request";

vi.mock("@/lib/auth", async () =>
  (await import("@/lib/fixtures/signed-in")).signedIn(),
);

/** A fetch that runs the real POST /api/requests handler, with no server. */
const viaApi: typeof fetch = async (url, init) =>
  POST(new Request(`http://localhost${url}`, init as RequestInit));

const form = {
  title: "  Badge printer out of labels ",
  details: "Reception ran out this morning.",
  team: "operations",
  priority: "high",
};

beforeEach(async () => {
  await query("delete from requests");
});

describe("submitRequest", () => {
  it("files a request through /api/requests, which then appears on the list", async () => {
    const outcome = await submitRequest(form, viaApi);

    expect(outcome).toMatchObject({
      status: "success",
      message:
        'Filed "Badge printer out of labels". It is on the requests list.',
    });
    const [filed] = await listRequests();
    expect(filed).toMatchObject({
      title: "Badge printer out of labels",
      team: "operations",
      priority: "high",
      status: "open",
    });
    expect(outcome.status === "success" && outcome.id).toBe(filed.id);
  });

  it("rejects invalid values with field errors, without calling the API", async () => {
    const post = vi.fn<typeof fetch>();

    const outcome = await submitRequest(
      // An empty team; whether a named team is the customer's is the API's
      // check, since the browser doesn't have the customer's teams.
      { ...form, title: " ", team: "" },
      post,
    );

    expect(post).not.toHaveBeenCalled();
    expect(outcome.status).toBe("error");
    expect(
      outcome.status === "error" && Object.keys(outcome.errors).sort(),
    ).toEqual(["team", "title"]);
  });

  it("reports an API failure or a network error as an error outcome", async () => {
    const failing = vi.fn<typeof fetch>(
      async () => new Response("", { status: 500 }),
    );
    expect(await submitRequest(form, failing)).toMatchObject({
      status: "error",
      message: expect.stringContaining("500"),
    });

    const offline = vi.fn<typeof fetch>(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await submitRequest(form, offline)).toMatchObject({
      status: "error",
      message: expect.stringContaining("connection"),
    });
  });

  it("reports an unconfirmed outcome when a 2xx answer is not a request", async () => {
    const malformed = vi.fn<typeof fetch>(async () =>
      Response.json({ id: 1 }, { status: 201 }),
    );

    expect(await submitRequest(form, malformed)).toEqual({
      status: "error",
      message:
        "WorkBot could not confirm the request was filed. Check the requests list before resubmitting.",
      errors: {},
    });
  });
});
