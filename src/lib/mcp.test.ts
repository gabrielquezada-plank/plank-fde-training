import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { connectMcp, withMcp } from "@/lib/mcp";

/** A server with 2 tools, one that echoes and one that fails, linked in memory. */
async function linkedServer() {
  const server = new McpServer({ name: "test", version: "1.0.0" });
  server.registerTool(
    "echo",
    { description: "Echoes the text twice", inputSchema: { text: z.string() } },
    async ({ text }) => ({
      content: [
        { type: "text", text },
        { type: "text", text: text.toUpperCase() },
      ],
    }),
  );
  server.registerTool(
    "fail",
    { description: "Always fails", inputSchema: {} },
    async () => ({
      isError: true,
      content: [{ type: "text", text: "Bad credentials" }],
    }),
  );
  const [client, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  return { client, server };
}

describe("connectMcp", () => {
  it("lists the server's tools with their schemas", async () => {
    const { client } = await linkedServer();
    const mcp = await connectMcp(client);
    expect(mcp.tools.map((t) => t.name)).toEqual(["echo", "fail"]);
    expect(mcp.tools[0].inputSchema).toMatchObject({
      type: "object",
      properties: { text: { type: "string" } },
    });
    await mcp.close();
  });

  it("joins a call's text parts", async () => {
    const { client } = await linkedServer();
    const mcp = await connectMcp(client);
    expect(await mcp.call("echo", { text: "hi" })).toBe("hi\nHI");
    await mcp.close();
  });

  it("throws the server's message when the result is an error", async () => {
    const { client } = await linkedServer();
    const mcp = await connectMcp(client);
    await expect(mcp.call("fail", {})).rejects.toThrow(
      "fail failed: Bad credentials",
    );
    await mcp.close();
  });
});

describe("withMcp", () => {
  it("closes the connection after fn throws, and passes the error on", async () => {
    const { client } = await linkedServer();
    let closed = 0;
    const connect = async () => {
      const mcp = await connectMcp(client);
      return {
        ...mcp,
        close: async () => {
          closed++;
          await mcp.close();
        },
      };
    };

    await expect(
      withMcp(connect, async (mcp) => {
        await mcp.call("fail", {});
      }),
    ).rejects.toThrow("Bad credentials");
    expect(closed).toBe(1);
  });

  it("returns fn's result and closes", async () => {
    const { client } = await linkedServer();
    let closed = false;
    client.onclose = () => void (closed = true);

    const text = await withMcp(
      () => connectMcp(client),
      (mcp) => mcp.call("echo", { text: "ok" }),
    );

    expect(text).toBe("ok\nOK");
    expect(closed).toBe(true);
  });
});
