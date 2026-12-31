import type { IncomingMessage } from "node:http";
import { once } from "node:events";

import postgres from "postgres";
import { type WebSocket, WebSocketServer } from "ws";

import { redeemTicket, sessionUser } from "@/lib/auth";
import { callName, CHANNEL, Envelope, publish } from "@/lib/calls";
import {
  ACCESS_ENDED,
  ClientFrame,
  type ServerFrame,
} from "@/lib/realtime-model";
import { logError } from "@/lib/redact";
import { permits, type User } from "@/lib/roles";

/*
 * The WebSocket server of live calls (pnpm realtime). It holds connections
 * for as long as a call lasts, which a Vercel function can't. Several can
 * run: each hears every frame from Postgres and gives it to its own sockets.
 */

/** Someone connected: a caller in one call, or the team watching them all. */
type Member = {
  session: string;
  call?: string;
  alive: boolean;
  sent: number[];
};

/** At most this many notes in this long, from one connection. */
const NOTES = { count: 10, ms: 10_000 };

const roleFor = ({ call }: Pick<Member, "call">) => (call ? "agent" : "viewer");

export async function startRealtime({
  port,
  host = "localhost",
  database,
  origins,
  checkMs = 30_000,
}: {
  port: number;
  host?: string;
  /** A direct address: LISTEN doesn't work through a pooler. */
  database: string;
  /** The app's addresses. A browser sends its page's; others are refused. */
  origins: string[];
  /** How often each connection and its owner's access are checked. */
  checkMs?: number;
}): Promise<{ port: number; close(): Promise<void> }> {
  const members = new Map<WebSocket, Member>();
  const send = (socket: WebSocket, frame: ServerFrame) =>
    socket.send(JSON.stringify(frame));

  function deliver(payload: string) {
    let parsed;
    try {
      parsed = Envelope.safeParse(JSON.parse(payload));
    } catch {
      return;
    }
    if (!parsed.success) return;
    const { frame } = parsed.data;
    for (const [socket, { call }] of members) {
      // A caller hears only the notes in their own call.
      const theirs =
        frame.type === "note" && call !== undefined && frame.call === call;
      if (call === undefined || theirs) send(socket, frame);
    }
  }

  /** The member's user, unless their access has ended; then it closes. */
  async function allowed(
    socket: WebSocket,
    member: Member,
  ): Promise<User | undefined> {
    const user = await sessionUser(member.session);
    if (user && permits(user.role, roleFor(member))) return user;
    members.delete(socket);
    socket.close(ACCESS_ENDED, "Access ended");
    return undefined;
  }

  async function join(socket: WebSocket, request: IncomingMessage) {
    const { searchParams } = new URL(request.url ?? "/", "http://localhost");
    const pass = await redeemTicket(searchParams.get("ticket") ?? "");
    if (!pass) {
      socket.close(4401, "No valid pass");
      return undefined;
    }
    const member: Member = {
      session: pass.session,
      call: pass.call ? callName(pass.call) : undefined,
      alive: true,
      sent: [],
    };
    if (!(await allowed(socket, member))) return undefined;
    if (socket.readyState !== socket.OPEN) return undefined;
    members.set(socket, member);
    return member;
  }

  async function note(socket: WebSocket, member: Member, data: string) {
    let input: unknown;
    try {
      input = JSON.parse(data);
    } catch {
      input = undefined;
    }
    const frame = ClientFrame.safeParse(input);
    if (!frame.success || member.call) {
      return send(socket, { type: "refused", reason: "That isn't a note." });
    }
    const now = Date.now();
    member.sent = member.sent.filter((at) => at > now - NOTES.ms);
    if (member.sent.length >= NOTES.count) {
      return send(socket, {
        type: "refused",
        reason: "Too many notes. Wait a few seconds.",
      });
    }
    member.sent.push(now);
    // Asked again for each note: a role can change during a call.
    const user = await allowed(socket, member);
    if (!user) return;
    if (!permits(user.role, "agent")) {
      return send(socket, {
        type: "refused",
        reason: "Writing into a call needs the agent role.",
      });
    }
    await publish({ ...frame.data, from: user.name });
  }

  const listener = postgres(database, { max: 1, onnotice: () => {} });
  await listener.listen(CHANNEL, deliver);

  const server = new WebSocketServer({
    port,
    host,
    maxPayload: 4_096,
    verifyClient: ({ origin }: { origin: string }) => origins.includes(origin),
  });
  server.on("connection", (socket, request) => {
    const joined = join(socket, request).catch((error) => {
      logError("Could not let someone into the live calls", error);
      socket.close(1011);
      return undefined;
    });
    socket.on("message", async (data) => {
      const member = await joined;
      if (!member || !members.has(socket)) return;
      await note(socket, member, String(data)).catch((error) =>
        logError("Could not pass a note on", error),
      );
    });
    socket.on("pong", async () => {
      const member = await joined;
      if (member) member.alive = true;
    });
    // An oversized or broken frame: ws closes the connection by itself.
    socket.on("error", () => {});
    socket.on("close", async (code) => {
      const member = await joined;
      members.delete(socket);
      // 1006 is a lost connection, and the page is on its way back.
      if (member?.call && code <= 1005) {
        await publish({ type: "ended", call: member.call });
      }
    });
  });

  const checking = setInterval(() => {
    for (const [socket, member] of members) {
      if (!member.alive) {
        socket.terminate();
        continue;
      }
      member.alive = false;
      socket.ping();
      allowed(socket, member).catch((error) =>
        logError("Could not check who follows the calls", error),
      );
    }
  }, checkMs);

  try {
    await once(server, "listening");
  } catch (error) {
    clearInterval(checking);
    await listener.end();
    throw error;
  }
  return {
    port: (server.address() as { port: number }).port,
    async close() {
      clearInterval(checking);
      for (const socket of server.clients) socket.terminate();
      await new Promise((resolve) => server.close(resolve));
      await listener.end();
    },
  };
}
