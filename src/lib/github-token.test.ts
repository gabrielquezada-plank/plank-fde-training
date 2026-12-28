import { beforeEach, describe, expect, it, vi } from "vitest";

import { createUser } from "@/lib/auth";
import { withTrace } from "@/lib/caller";
import { revokeToken, saveToken } from "@/lib/credentials";
import { query } from "@/lib/db";
import { fakeGitHub } from "@/lib/fake-github";
import { githubConnect, githubTools } from "@/lib/github";
import type { McpConnection } from "@/lib/mcp";

// Whose token reaches GitHub. The transport is faked: it records the token
// it was given, and hands back an in-memory server.

const APP = "the-app-token";
const ANA = `github_pat_${"ana1".repeat(8)}`;
const github = vi.hoisted(() => ({
  used: [] as string[],
  refuse: undefined as string | undefined,
  connect: undefined as unknown as () => Promise<McpConnection>,
  appToken: undefined as string | undefined,
}));
vi.mock("@/lib/env", async (original) => ({
  ...(await original<typeof import("@/lib/env")>()),
  GITHUB_REPO: "fieldstone/tickets",
  get GITHUB_TOKEN() {
    return github.appToken;
  },
}));
vi.mock("@/lib/mcp", async (original) => {
  const actual = await original<typeof import("@/lib/mcp")>();
  return {
    ...actual,
    remote: (_url: string, token: string) => token,
    connectMcp: (transport: unknown) => {
      if (typeof transport !== "string") {
        return actual.connectMcp(transport as never);
      }
      github.used.push(transport);
      return transport === github.refuse
        ? Promise.reject(new Error("401 unauthorized"))
        : github.connect();
    },
  };
});

const ticket = (key: string) => ({ title: "Dock light", body: "Out.", key });
let ana: string;
const file = (userId: string | undefined, key: string) =>
  withTrace({ role: "agent", userId }, () => githubTools()[1].run(ticket(key)));

beforeEach(async () => {
  await query("delete from users");
  await query("delete from filings");
  const fake = fakeGitHub("fieldstone/tickets");
  Object.assign(github, {
    used: [],
    refuse: undefined,
    connect: fake.connect,
    appToken: APP,
  });
  ana = (await createUser({ name: "Ana", kind: "person", role: "agent" })).id;
});

describe("whose token files a ticket", () => {
  it("is the user's own when they connected one, and the app's otherwise", async () => {
    await file(ana, "A-1");
    await saveToken(ana, "github", ANA);
    await file(ana, "A-2");
    await file(undefined, "A-3");
    await revokeToken(ana, "github");
    await file(ana, "A-4");
    expect(github.used).toEqual([APP, ANA, APP, APP]);
  });

  it("stays the app's for the sync, which runs for nobody", async () => {
    await saveToken(ana, "github", ANA);
    await (await githubConnect({ readOnly: true })).close();
    expect(github.used).toEqual([APP]);
  });

  it("is never the app's in place of an own token that fails, and the ticket can be filed again at once", async () => {
    await saveToken(ana, "github", ANA);
    github.refuse = ANA;
    await expect(file(ana, "A-1")).rejects.toThrow(
      /the token this person connected, and did nothing.*401 unauthorized/,
    );
    expect(github.used).toEqual([ANA]);

    github.refuse = undefined;
    expect(await file(ana, "A-1")).toMatch(/^Filed ticket #1/);
  });

  it("says so when there is none at all", async () => {
    github.appToken = undefined;
    await expect(file(ana, "A-1")).rejects.toThrow(
      "There is no GitHub token to use.",
    );
  });
});
