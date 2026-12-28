// Generated from content/entities/location.json by pnpm generate. Don't edit.

import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET, POST } from "@/app/api/admin/locations/route";
import {
  BadRequest,
  GetResponse,
  PostResponse,
} from "@/app/api/admin/locations/types";
import { query } from "@/lib/db";

vi.mock("@/lib/auth", async () =>
  (await import("@/lib/fixtures/signed-in")).signedIn(),
);

const post = (body: string) =>
  POST(
    new Request("http://localhost/api/admin/locations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    }),
  );

beforeEach(async () => {
  await query("delete from locations");
});

describe("/api/admin/locations", () => {
  it("POST creates a location from its required fields, with the defaults", async () => {
    const response = await post(
      JSON.stringify({ name: "Sample Name", city: "Sample City" }),
    );

    expect(response.status).toBe(201);
    expect(PostResponse.parse(await response.json())).toMatchObject({
      name: "Sample Name",
      city: "Sample City",
      kind: "warehouse",
      dock_doors: null,
      notes: null,
    });
  });

  it("POST refuses a location without name, naming it", async () => {
    const response = await post(JSON.stringify({ city: "Sample City" }));

    expect(response.status).toBe(400);
    expect(BadRequest.parse(await response.json()).issues).toContainEqual(
      expect.objectContaining({ path: ["name"], message: "Name is required." }),
    );
  });

  it("POST refuses a body that is not JSON", async () => {
    const response = await post("{");

    expect(response.status).toBe(400);
    expect(BadRequest.parse(await response.json()).issues[0].code).toBe(
      "invalid_json",
    );
  });

  it("GET returns every location", async () => {
    await post(JSON.stringify({ name: "Sample Name", city: "Sample City" }));

    const response = await GET(
      new Request("http://localhost/api/admin/locations"),
    );

    expect(response.status).toBe(200);
    expect(GetResponse.parse(await response.json()).locations).toHaveLength(1);
  });
});
