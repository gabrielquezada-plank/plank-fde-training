// Generated from content/entities/vendor.json by pnpm generate. Don't edit.

import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET, POST } from "@/app/api/admin/vendors/route";
import {
  BadRequest,
  GetResponse,
  PostResponse,
} from "@/app/api/admin/vendors/types";
import { query } from "@/lib/db";

vi.mock("@/lib/auth", async () =>
  (await import("@/lib/fixtures/signed-in")).signedIn(),
);

const post = (body: string) =>
  POST(
    new Request("http://localhost/api/admin/vendors", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    }),
  );

beforeEach(async () => {
  await query("delete from vendors");
});

describe("/api/admin/vendors", () => {
  it("POST creates a vendor from its required fields, with the defaults", async () => {
    const response = await post(JSON.stringify({ name: "Sample Name" }));

    expect(response.status).toBe(201);
    expect(PostResponse.parse(await response.json())).toMatchObject({
      name: "Sample Name",
      category: "supplies",
      payment_terms_days: 30,
      contact_email: null,
      phone: null,
      notes: null,
    });
  });

  it("POST refuses a vendor without name, naming it", async () => {
    const response = await post(JSON.stringify({}));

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

  it("GET returns every vendor", async () => {
    await post(JSON.stringify({ name: "Sample Name" }));

    const response = await GET(
      new Request("http://localhost/api/admin/vendors"),
    );

    expect(response.status).toBe(200);
    expect(GetResponse.parse(await response.json()).vendors).toHaveLength(1);
  });
});
