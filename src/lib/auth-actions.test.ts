import { beforeEach, describe, expect, it, vi } from "vitest";

import { createUser, issueKey, listUsers, userOf } from "@/lib/auth";
import { addUser, endKey, signIn, signOut } from "@/lib/auth-actions";
import { query } from "@/lib/db";
import { SIGN_IN } from "@/lib/rate-limit";

const request = vi.hoisted(() => ({
  headers: new Headers(),
  jar: new Map<string, { value: string; options?: unknown }>(),
}));
vi.mock("next/headers", () => ({
  headers: async () => request.headers,
  cookies: async () => ({
    get: (name: string) => request.jar.get(name),
    set: (name: string, value: string, options: unknown) =>
      request.jar.set(name, { value, options }),
    delete: (name: string) => request.jar.delete(name),
  }),
}));
vi.mock("next/cache", async (original) => ({
  ...(await original<typeof import("next/cache")>()),
  refresh: vi.fn(),
}));

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};
const add = async (role: "viewer" | "admin") =>
  issueKey((await createUser({ name: role, kind: "person", role })).id);

beforeEach(async () => {
  await query("delete from users");
  await query("delete from rate_limits");
  request.headers = new Headers({ "x-forwarded-proto": "https" });
  request.jar.clear();
});

describe("signIn", () => {
  it("sets a session cookie scripts can't read and returns to the page", async () => {
    const key = await add("viewer");
    await expect(
      signIn({}, form({ key: ` ${key} `, next: "/admin/tickets" })),
    ).rejects.toMatchObject({
      digest: expect.stringContaining(";/admin/tickets;"),
    });
    const { value, options } = request.jar.get("session")!;
    expect(options).toEqual({
      httpOnly: true,
      sameSite: "lax",
      secure: true,
      path: "/",
      maxAge: 604800,
    });
    const cookie = new Headers({ cookie: `session=${value}` });
    expect((await userOf(cookie))?.name).toBe("viewer");

    await expect(signOut()).rejects.toMatchObject({
      digest: expect.stringContaining(";/;"),
    });
    expect(request.jar.size).toBe(0);
    expect(await userOf(cookie)).toBeUndefined();
  });

  it("refuses a wrong key, then any key once there were too many", async () => {
    const key = await add("viewer");
    for (let i = 0; i < SIGN_IN.limit; i++) {
      expect((await signIn({}, form({ key: "wb_wrong" }))).error).toMatch(
        "That key doesn't work.",
      );
    }
    expect(await signIn({}, form({ key }))).toEqual({ error: SIGN_IN.message });
    expect(request.jar.size).toBe(0);
  });
});

describe("the users page's actions", () => {
  const ana = { name: "Ana", kind: "person", role: "agent" };

  it("an admin adds someone, sees the key once, and revokes it", async () => {
    request.headers.set("authorization", `Bearer ${await add("admin")}`);
    const { key } = await addUser({}, form(ana));
    const mine = new Headers({ authorization: `Bearer ${key}` });
    expect((await userOf(mine))?.name).toBe("Ana");
    expect((await addUser({}, form(ana))).error).toMatch(/already a user/);
    expect((await addUser({}, form({ ...ana, role: "owner" }))).error).toBe(
      "Choose a role.",
    );

    const row = (await listUsers()).find(({ name }) => name === "Ana")!;
    await endKey(row.keys[0].id);
    expect(await userOf(mine)).toBeUndefined();
  });

  it("a viewer can't", async () => {
    request.headers.set("authorization", `Bearer ${await add("viewer")}`);
    await expect(addUser({}, form(ana))).rejects.toMatchObject({
      digest: expect.stringContaining(";403"),
    });
    expect(await listUsers()).toHaveLength(1);
  });
});
