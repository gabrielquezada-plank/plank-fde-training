import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";

import { GET, POST } from "@/app/api/requests/route";
import { GetResponse, PostResponse } from "@/app/api/requests/types";

const url = "http://localhost/api/requests";
const post = (body: string) =>
  POST(
    new Request(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    }),
  );

const ErrorResponse = z.object({
  issues: z.array(z.object({ message: z.string() })).nonempty(),
});

beforeEach(() => {
  delete (globalThis as Record<symbol, unknown>)[
    Symbol.for("workbot.requests")
  ];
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

    const response = await GET();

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
    const { issues } = ErrorResponse.parse(await response.json());
    expect(issues.map((issue) => issue.message)).toEqual([
      "Enter a title.",
      "Choose a team.",
    ]);
    const { requests } = GetResponse.parse(await (await GET()).json());
    expect(requests).toEqual([]);
  });

  it("POST answers 400 for a body that is not JSON", async () => {
    const response = await post("not json");

    expect(response.status).toBe(400);
    ErrorResponse.parse(await response.json());
  });
});
