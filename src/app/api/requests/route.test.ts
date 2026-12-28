import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET, POST } from "@/app/api/requests/route";
import {
  BadRequest,
  GetResponse,
  PostResponse,
} from "@/app/api/requests/types";
import { query } from "@/lib/db";

vi.mock("@/lib/auth", async () =>
  (await import("@/lib/fixtures/signed-in")).signedIn(),
);

const url = "http://localhost/api/requests";
const post = (body: string) =>
  POST(
    new Request(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    }),
  );

const expectBadRequestIssueKeys = (body: BadRequest) => {
  expect(body.issues.length).toBeGreaterThan(0);
  for (const issue of body.issues) {
    expect(Object.keys(issue).sort()).toEqual(["code", "message", "path"]);
  }
};

beforeEach(async () => {
  await query("delete from requests");
});

describe("/api/requests", () => {
  it("POST creates a request validated by the shared schema", async () => {
    const response = await post(
      JSON.stringify({
        title: "  Order more badge labels ",
        details: "The front desk ran out.",
        team: "operations",
      }),
    );

    expect(response.status).toBe(201);
    const created = PostResponse.parse(await response.json());
    expect(created).toMatchObject({
      title: "Order more badge labels",
      team: "operations",
      priority: "normal",
      status: "open",
    });
  });

  it("GET returns every request, newest first", async () => {
    await post(
      JSON.stringify({ title: "First", details: "a", team: "support" }),
    );
    await post(
      JSON.stringify({ title: "Second", details: "b", team: "finance" }),
    );

    const response = await GET(new Request(url));

    expect(response.status).toBe(200);
    const { requests } = GetResponse.parse(await response.json());
    expect(requests.map((request) => request.title)).toEqual([
      "Second",
      "First",
    ]);
  });

  it("POST answers 400 with the validation issues for invalid input", async () => {
    const response = await post(
      JSON.stringify({ title: " ", details: "x", team: "design" }),
    );

    expect(response.status).toBe(400);
    const body = BadRequest.parse(await response.json());
    expect(body.issues.map((issue) => issue.message)).toEqual([
      "Enter a title.",
      "Choose a team.",
    ]);
    expect(body.issues.map((issue) => issue.path[0])).toEqual([
      "title",
      "team",
    ]);
    expectBadRequestIssueKeys(body);
    const { requests } = GetResponse.parse(
      await (await GET(new Request(url))).json(),
    );
    expect(requests).toEqual([]);
  });

  it("POST answers 400 with BadRequest issues for a body that is not an object", async () => {
    const response = await post("[]");

    expect(response.status).toBe(400);
    const body = BadRequest.parse(await response.json());
    expectBadRequestIssueKeys(body);
  });

  it("POST answers 400 for a body that is not JSON", async () => {
    const response = await post("{not json");

    expect(response.status).toBe(400);
    const body = BadRequest.parse(await response.json());
    expectBadRequestIssueKeys(body);
  });
});
