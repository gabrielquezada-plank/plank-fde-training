import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  authorized,
  createUser,
  endSession,
  issueKey,
  listUsers,
  requireUser,
  revokeKey,
  safeNext,
  startSession,
  userOf,
} from "@/lib/auth";
import { query } from "@/lib/db";
import { callerKey } from "@/lib/rate-limit";
import { permits, type Role, ROLES } from "@/lib/roles";
import { PUBLIC_PAGES } from "@/proxy";

const from = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({
  headers: async () => from.headers,
  cookies: async () => ({ get: () => undefined, set() {}, delete() {} }),
}));

const bearer = (key: string) => new Headers({ authorization: `Bearer ${key}` });
const cookie = (token: string) => new Headers({ cookie: `session=${token}` });

const add = async (role: Role, name = `A ${role}`) => {
  const user = await createUser({ name, kind: "person", role });
  return { user, key: await issueKey(user.id) };
};
const keyIds = async () =>
  (await listUsers()).flatMap(({ keys }) => keys.map(({ id }) => id));

beforeEach(async () => {
  await query("delete from users");
  from.headers = new Headers();
});

describe("keys", () => {
  it("stores a key as a hash and its last 4 characters", async () => {
    const { key } = await add("viewer");
    expect(key).toMatch(/^wb_[\w-]{43}$/);
    const [row] = await query("select * from keys");
    expect(row.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.last4).toBe(key.slice(-4));
    expect(JSON.stringify(row)).not.toContain(key.slice(0, -4));
  });

  it("proves its owner, and a second key works beside the first", async () => {
    const { user, key } = await add("agent");
    const second = await issueKey(user.id);
    expect(await userOf(bearer(key))).toEqual(user);
    expect(await userOf(bearer(second))).toEqual(user);

    await revokeKey((await keyIds())[0]);
    expect(await userOf(bearer(key))).toBeUndefined();
    expect(await userOf(bearer(second))).toEqual(user);
  });

  it("proves nobody when unknown, and doesn't fall back to the cookie", async () => {
    const { key } = await add("agent");
    const headers = cookie((await startSession(key))!);
    headers.set("authorization", "Bearer wb_wrong");
    expect(await userOf(headers)).toBeUndefined();
    expect(await userOf(new Headers())).toBeUndefined();
  });

  it("records the last use", async () => {
    const { key } = await add("agent");
    expect((await listUsers())[0].keys[0].usedAt).toBeNull();
    await userOf(bearer(key));
    expect((await listUsers())[0].keys[0].usedAt).toBeInstanceOf(Date);
  });

  it("takes a name once", async () => {
    await add("agent", "Ana");
    await expect(add("admin", " Ana ")).rejects.toThrow(
      "There is already a user named Ana.",
    );
  });
});

describe("sessions", () => {
  it("starts from a live key only, and stores the token as a hash", async () => {
    const { user, key } = await add("viewer");
    const token = (await startSession(key))!;
    expect(await userOf(cookie(token))).toEqual(user);
    const [row] = await query("select * from sessions");
    expect(JSON.stringify(row)).not.toContain(token);

    expect(await startSession("wb_wrong")).toBeUndefined();
    // A session's token is no key, and a key is no session.
    expect(await userOf(bearer(token))).toBeUndefined();
    expect(await userOf(cookie(key))).toBeUndefined();
  });

  it("ends with its key", async () => {
    const { key } = await add("viewer");
    const token = (await startSession(key))!;
    await revokeKey((await keyIds())[0]);
    expect(await userOf(cookie(token))).toBeUndefined();
    expect(await startSession(key)).toBeUndefined();
  });

  it("ends when it expires", async () => {
    const { key } = await add("viewer");
    const token = (await startSession(key))!;
    await query("update sessions set expires_at = now() - interval '1 second'");
    expect(await userOf(cookie(token))).toBeUndefined();
  });

  it("ends at sign-out, and only that one", async () => {
    const { user, key } = await add("viewer");
    const [one, two] = [await startSession(key), await startSession(key)];
    await endSession(one!);
    expect(await userOf(cookie(one!))).toBeUndefined();
    expect(await userOf(cookie(two!))).toEqual(user);
  });
});

describe("roles", () => {
  it("each grants everything below it", () => {
    const granted = ROLES.map((has) => ROLES.filter((r) => permits(has, r)));
    expect(granted).toEqual([
      ["viewer"],
      ["viewer", "agent"],
      ["viewer", "agent", "admin"],
    ]);
  });

  it("a route answers 401 without a caller and 403 below the role", async () => {
    const { user, key } = await add("viewer");
    const ask = (headers: Headers, role: Role) =>
      authorized(new Request("http://localhost/api/x", { headers }), role);
    expect(await ask(new Headers(), "viewer")).toMatchObject({ status: 401 });
    expect(await ask(bearer(key), "agent")).toMatchObject({ status: 403 });
    expect(await ask(bearer(key), "viewer")).toEqual(user);
  });

  it("a page goes to sign-in and back, or answers 403 below the role", async () => {
    from.headers = new Headers({ "x-workbot-path": "/requests?team=it" });
    await expect(requireUser("viewer")).rejects.toMatchObject({
      digest: expect.stringContaining("/sign-in?next=%2Frequests%3Fteam%3Dit;"),
    });
    const { user, key } = await add("viewer");
    from.headers = bearer(key);
    await expect(requireUser("agent")).rejects.toMatchObject({
      digest: expect.stringContaining(";403"),
    });
    expect(await requireUser("viewer")).toEqual(user);
  });

  it("a signed-in caller's paid calls count by user, on any browser", async () => {
    const { user, key } = await add("agent");
    const headers = bearer(key);
    headers.set("cookie", "visitor=v1");
    expect(await callerKey(new Request("http://localhost", { headers }))).toBe(
      `user:${user.id}`,
    );
  });
});

describe("safeNext", () => {
  it.each(["/requests/1?x=2", "/admin", "/"])("keeps %s", (next) => {
    expect(safeNext(next)).toBe(next);
  });

  it.each([
    "/\\attacker.example",
    "//attacker.example",
    "/.//attacker.example",
    "/a/..//attacker.example",
    "/\t/attacker.example",
    "https://attacker.example/requests",
    "javascript:alert(1)",
    "http://site.invalid/x",
    "",
    undefined,
    ["/a", "/b"],
  ])("sends %j to the requests instead", (next) => {
    expect(safeNext(next)).toBe("/requests");
  });
});

// Every way in, found on disk, so a new one without a check fails here.
describe("every way in is checked", () => {
  const files = readdirSync("src", { recursive: true, encoding: "utf8" })
    .map((file) => `src/${file}`)
    .filter((file) => /\.tsx?$/.test(file) && !file.includes(".test."));

  /** Actions open to anyone: a browser's own memory, chats and session. */
  const PUBLIC_ACTIONS = [
    "forgetAllConversations",
    "forgetAllMemories",
    "forgetConversation",
    "forgetMemory",
    "makePhoneCode",
    "signIn",
    "signOut",
    "unlinkChannel",
  ];
  /** Routes open to anyone, or that check a signature of their own. */
  const PUBLIC_ROUTES = [
    "chat",
    "chat/[id]/stream",
    "health",
    "inngest",
    "webhooks/github",
    "webhooks/slack",
    "webhooks/twilio",
    "webhooks/twilio/status",
  ];

  it("each Server Action sends a caller with no session to sign-in", async () => {
    const open: string[] = [];
    let checked = 0;
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      // Inline actions would escape this test, so there are none.
      expect(text, file).not.toMatch(/^[ \t]+"use server"/m);
      if (!/^(\/\/.*\n|\s)*"use server"/.test(text)) continue;
      const actions = await import(path.resolve(file));
      for (const [name, action] of Object.entries(actions)) {
        if (PUBLIC_ACTIONS.includes(name)) continue;
        checked++;
        const error = await (
          action as (...args: unknown[]) => Promise<unknown>
        )(undefined, undefined, undefined).then(
          () => undefined,
          (e) => e,
        );
        if (!String(error?.digest).includes("/sign-in?next=")) open.push(name);
      }
    }
    expect(open).toEqual([]);
    expect(checked).toBeGreaterThan(15);
  });

  it("each route handler answers 401 to a caller with no key", async () => {
    const open: string[] = [];
    let checked = 0;
    for (const file of files) {
      if (!/^src\/app\/api\/.*\/route\.ts$/.test(file)) continue;
      const name = path.relative("src/app/api", path.dirname(file));
      if (PUBLIC_ROUTES.includes(name)) continue;
      const route = await import(path.resolve(file));
      for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"]) {
        if (!route[method]) continue;
        checked++;
        const response = await route[method](
          new Request("http://localhost/api", {
            method,
            body: method === "GET" ? undefined : "{}",
          }),
          { params: Promise.resolve({ id: crypto.randomUUID() }) },
        );
        if (response.status !== 401) open.push(`${method} ${name}`);
      }
    }
    expect(open).toEqual([]);
    expect(checked).toBeGreaterThan(8);
  });

  it("each page outside the public list checks the caller", () => {
    const open = files.filter((file) => {
      if (!/^src\/app\/.*page\.tsx$/.test(file)) return false;
      const url = `/${path.relative("src/app", path.dirname(file))}`;
      if (PUBLIC_PAGES.includes(url)) return false;
      const page = readFileSync(file, "utf8");
      // The check sits in the page or in the components beside it.
      const parts = [...page.matchAll(/from "@\/(app\/[^"]+)"/g)].map(
        ([, part]) => readFileSync(`src/${part}.tsx`, "utf8"),
      );
      return ![page, ...parts].some((text) =>
        /<SignedIn|await requireUser\(/.test(text),
      );
    });
    expect(open).toEqual([]);
  });
});
