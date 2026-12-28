import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";

/**
 * A small client for any MCP server: connect over a transport, list its
 * tools, call one, close. Streamable HTTP reaches a remote server; tests pass
 * an in-memory transport.
 */

/** A tool as the server lists it, with its input schema. */
export type McpTool = Awaited<ReturnType<Client["listTools"]>>["tools"][number];

/**
 * How long a tool call may take. A write is over or cut off by then, well
 * before its idempotency claim goes stale (STALE_MINUTES in tickets.ts).
 */
export const CALL_TIMEOUT_MS = 60_000;

/**
 * A tool call the server answered with an error. Unlike a timeout or a lost
 * connection, it means the server is done with the call.
 */
export class McpToolError extends Error {}

/** No connection was made, so no call was: whatever it was for didn't happen. */
export class NotConnected extends Error {}

export type McpConnection = {
  tools: McpTool[];
  /** Calls a tool and returns its text parts joined; throws the server's error. */
  call(name: string, args: Record<string, unknown>): Promise<string>;
  close(): Promise<void>;
};

/** The text parts of a tool result, joined by newlines. */
function textOf(content: unknown): string {
  return (Array.isArray(content) ? content : [])
    .filter(
      (part): part is { type: "text"; text: string } =>
        part?.type === "text" && typeof part.text === "string",
    )
    .map((part) => part.text)
    .join("\n");
}

/**
 * Connects over the transport and reads the whole tool list. An expired or
 * wrong token fails here, before any tool runs.
 */
export async function connectMcp(transport: Transport): Promise<McpConnection> {
  const client = new Client({ name: "workbot", version: "1.0.0" });
  await client.connect(transport);
  try {
    const tools: McpTool[] = [];
    let cursor: string | undefined;
    do {
      const page = await client.listTools(cursor ? { cursor } : undefined);
      tools.push(...page.tools);
      cursor = page.nextCursor;
    } while (cursor);
    return {
      tools,
      call: async (name, args) => {
        const result = await client.callTool(
          { name, arguments: args },
          undefined,
          { timeout: CALL_TIMEOUT_MS },
        );
        const text = textOf(result.content);
        if (result.isError) throw new McpToolError(`${name} failed: ${text}`);
        return text;
      },
      close: () => client.close(),
    };
  } catch (error) {
    await client.close();
    throw error;
  }
}

/** A Streamable HTTP transport with a bearer token and extra headers. */
export function remote(
  url: string,
  token: string,
  headers: Record<string, string> = {},
): Transport {
  return new StreamableHTTPClientTransport(new URL(url), {
    requestInit: {
      headers: { Authorization: `Bearer ${token}`, ...headers },
    },
  });
}

/** Opens a connection, runs fn with it, and closes it even if fn throws. */
export async function withMcp<T>(
  connect: () => Promise<McpConnection>,
  fn: (mcp: McpConnection) => Promise<T>,
): Promise<T> {
  const mcp = await connect().catch((error: Error) => {
    throw new NotConnected(error.message, { cause: error });
  });
  try {
    return await fn(mcp);
  } finally {
    await mcp.close();
  }
}
