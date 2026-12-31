import { beforeEach, describe, expect, it, vi } from "vitest";

import { PostResponse } from "@/app/api/realtime/types";
import { createUser, issueKey, redeemTicket, startSession } from "@/lib/auth";
import { query } from "@/lib/db";
import type { Role } from "@/lib/roles";

const env = vi.hoisted(() => ({
  url: "ws://localhost:3301" as string | undefined,
}));
vi.mock("@/lib/env", async (original) => ({
  ...(await original<typeof import("@/lib/env")>()),
  get REALTIME_URL() {
    return env.url;
  },
}));

const { POST } = await import("@/app/api/realtime/route");

const post = (headers: Record<string, string>, body: unknown = {}) =>
  POST(
    new Request("http://localhost/api/realtime", {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }),
  );
async function signIn(role: Role) {
  const { id } = await createUser({ name: role, kind: "person", role });
  const key = await issueKey(id);
  return { key, cookie: `session=${await startSession(key)}` };
}

beforeEach(async () => {
  env.url = "ws://localhost:3301";
  await query("delete from users");
  await query("delete from realtime_tickets");
});

describe("POST /api/realtime", () => {
  it("gives a pass that works once, kept as a hash", async () => {
    const { cookie } = await signIn("agent");
    const call = crypto.randomUUID();
    const response = await post({ cookie }, { call });
    expect(response.status).toBe(201);
    const { ticket } = PostResponse.parse(await response.json());
    expect(
      JSON.stringify(await query("select * from realtime_tickets")),
    ).not.toContain(ticket);
    expect(await redeemTicket(ticket)).toMatchObject({ call });
    expect(await redeemTicket(ticket)).toBeUndefined();
  });

  it("lets a viewer watch, and not call", async () => {
    const { cookie } = await signIn("viewer");
    expect((await post({ cookie })).status).toBe(201);
    const call = crypto.randomUUID();
    expect((await post({ cookie }, { call })).status).toBe(403);
  });

  it("refuses a key without a session, a bad body, and a site with no server", async () => {
    const { key, cookie } = await signIn("agent");
    expect((await post({ authorization: `Bearer ${key}` })).status).toBe(403);
    expect((await post({ cookie }, { call: "mine" })).status).toBe(400);
    env.url = undefined;
    expect((await post({ cookie })).status).toBe(503);
  });
});
