import { execFile } from "node:child_process";
import { promisify } from "node:util";

import postgres from "postgres";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import WebSocket from "ws";

import type { ServerFrame } from "@/lib/realtime-model";
import type { Role } from "@/lib/roles";

// 2 realtime servers over one Postgres, as when 2 instances run. It needs the
// Postgres of this machine, since an embedded database opens in one process,
// and skips where there is none.
const HERE = "postgres://localhost";
const NAME = `workbot_realtime_${process.pid}`;
const EMPTY = `${NAME}_empty`;
const ORIGIN = "http://app.test";

const admin = postgres(`${HERE}/postgres`, {
  max: 1,
  connect_timeout: 2,
  onnotice: () => {},
});
const found = await admin`select 1`.then(
  () => true,
  () => false,
);

describe.skipIf(!found)("live calls on Postgres", () => {
  let auth: typeof import("@/lib/auth");
  let calls: typeof import("@/lib/calls");
  let db: typeof import("@/lib/db");
  let servers: { port: number; close(): Promise<void> }[] = [];
  const open: WebSocket[] = [];

  beforeAll(async () => {
    await admin.unsafe(`create database ${NAME}`);
    vi.stubEnv("DATABASE_URL", `${HERE}/${NAME}`);
    auth = await import("@/lib/auth");
    calls = await import("@/lib/calls");
    db = await import("@/lib/db");
    const { startRealtime } = await import("@/lib/realtime");
    await db.query("select 1");
    const settings = {
      port: 0,
      database: `${HERE}/${NAME}`,
      origins: [ORIGIN],
      checkMs: 100,
    };
    servers = [await startRealtime(settings), await startRealtime(settings)];
  });
  afterEach(() => {
    for (const socket of open.splice(0)) socket.close();
  });
  afterAll(async () => {
    await Promise.all(servers.map((server) => server.close()));
    for (const name of [NAME, EMPTY]) {
      await admin.unsafe(`drop database if exists ${name} with (force)`);
    }
    await admin.end();
  });

  let people = 0;
  async function person(role: Role) {
    const name = `${role} ${++people}`;
    const user = await auth.createUser({ name, kind: "person", role });
    const token = (await auth.startSession(await auth.issueKey(user.id)))!;
    return {
      name,
      id: user.id,
      token,
      pass: (call?: string) =>
        auth.issueTicket(new Headers({ cookie: `session=${token}` }), call),
    };
  }
  /** A page connected to one of the 2 servers. */
  async function page(server: 0 | 1, ticket?: string, origin = ORIGIN) {
    const heard: ServerFrame[] = [];
    const socket = new WebSocket(
      `ws://localhost:${servers[server].port}?ticket=${ticket}`,
      { origin },
    );
    open.push(socket);
    const closed = new Promise<number>((resolve) =>
      socket.on("close", resolve),
    );
    socket.on("message", (data) => heard.push(JSON.parse(String(data))));
    await new Promise<void>((resolve, reject) => {
      socket.on("error", reject);
      // A ping comes once the server has let the page in.
      socket.on("ping", () => resolve());
      void closed.then(() => resolve());
    });
    return {
      heard,
      closed,
      socket,
      write: (frame: unknown) => socket.send(JSON.stringify(frame)),
      until: (check: (frames: ServerFrame[]) => unknown) =>
        vi.waitFor(() => expect(check(heard)).toBeTruthy(), 3_000),
    };
  }

  it("lets a caller on one server and the team on the other hear each other", async () => {
    const [caller, agent, viewer] = [
      await person("agent"),
      await person("agent"),
      await person("viewer"),
    ];
    const id = crypto.randomUUID();
    const call = calls.callName(id);
    const line = await page(0, await caller.pass(id));
    const other = await page(0, await caller.pass(crypto.randomUUID()));
    const team = await page(1, await agent.pass());
    const watching = await page(1, await viewer.pass());

    const turn = { type: "turn", call, role: "caller", text: "It leaks." };
    await calls.publish(turn as ServerFrame);
    await team.until((frames) => frames.length === 1);
    await watching.until((frames) => frames.length === 1);
    expect(team.heard).toEqual([turn]);

    // A viewer watches, and can't speak.
    watching.write({ type: "note", call, text: "Hello" });
    await watching.until((frames) => frames.at(-1)?.type === "refused");

    team.write({ type: "note", call, text: "Someone is coming." });
    await line.until((frames) => frames.length === 1);
    const note = {
      type: "note",
      call,
      from: agent.name,
      text: "Someone is coming.",
    };
    // Only the note, only in that call; the caller knows what was said.
    expect(line.heard).toEqual([note]);
    expect(other.heard).toEqual([]);
    await team.until((frames) => frames.length === 2);

    line.socket.close(1000);
    await team.until((frames) => frames.at(-1)?.type === "ended");
  });

  it("takes nothing from a caller's page, and nothing malformed", async () => {
    const agent = await person("agent");
    const id = crypto.randomUUID();
    const call = calls.callName(id);
    const line = await page(0, await agent.pass(id));
    const team = await page(1, await agent.pass());
    line.write({ type: "turn", call, role: "workbot", text: "Made up" });
    line.write({ type: "note", call, text: "Made up" });
    line.socket.send("{");
    await line.until((frames) => frames.length === 3);
    expect(line.heard.every(({ type }) => type === "refused")).toBe(true);
    expect(team.heard).toEqual([]);

    for (let i = 0; i < 12; i++) team.write({ type: "note", call, text: "x" });
    await team.until(
      (frames) => frames.filter(({ type }) => type === "refused").length === 2,
    );
    team.write({ type: "note", call, text: "x".repeat(5_000) });
    expect(await team.closed).toBe(1009);
  });

  it("lets nobody in without a pass, twice with one, or from another site", async () => {
    const viewer = await person("viewer");
    expect(await (await page(0, "made-up")).closed).toBe(4401);
    const pass = await viewer.pass();
    await page(0, pass);
    expect(await (await page(1, pass)).closed).toBe(4401);
    const late = await viewer.pass();
    await db.query("update realtime_tickets set expires_at = now()");
    expect(await (await page(0, late)).closed).toBe(4401);
    await expect(
      page(0, await viewer.pass(), "http://elsewhere.test"),
    ).rejects.toThrow("401");
    // A viewer can't be a caller, whatever pass they hold.
    const asCaller = await page(0, await viewer.pass(crypto.randomUUID()));
    expect(await asCaller.closed).toBe(4403);
  });

  it("closes on someone who signs out, or whose key is revoked", async () => {
    const [left, revoked] = [await person("viewer"), await person("agent")];
    const pages = [
      await page(0, await left.pass()),
      await page(1, await revoked.pass()),
    ];
    await auth.endSession(left.token);
    await db.query("update keys set revoked_at = now() where user_id = $1", [
      revoked.id,
    ]);
    expect(await pages[0].closed).toBe(4403);
    expect(await pages[1].closed).toBe(4403);
  });

  it("drops another customer's frame, and shortens one too long for Postgres", async () => {
    const viewer = await person("viewer");
    const team = await page(0, await viewer.pass());
    const frame = { type: "turn", call: "aaaaaaaa", role: "caller" };
    const send = (payload: string) =>
      admin
        .unsafe("select 1")
        .then(() =>
          db.query("select pg_notify($1, $2)", [calls.CHANNEL, payload]),
        );
    await send(
      JSON.stringify({ tenant: "other", frame: { ...frame, text: "" } }),
    );
    await send("not json");
    await calls.publish({
      ...frame,
      text: "\u0001".repeat(2_000),
    } as ServerFrame);
    await team.until((frames) => frames.length > 0);
    expect(team.heard).toHaveLength(1);
    expect(team.heard[0]).toMatchObject({ text: expect.stringMatching(/…$/) });
  });

  it("starts 3 processes at once on an empty database", async () => {
    await admin.unsafe(`create database ${EMPTY}`);
    const run = () =>
      promisify(execFile)(
        process.execPath,
        ["--import", "tsx", "cli/users.ts"],
        { env: { ...process.env, DATABASE_URL: `${HERE}/${EMPTY}` } },
      );
    const started = await Promise.allSettled([run(), run(), run()]);
    expect(started.map(({ status }) => status)).toEqual(
      Array(3).fill("fulfilled"),
    );
  }, 30_000);
});
