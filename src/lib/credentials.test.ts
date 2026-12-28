import { beforeEach, describe, expect, it, vi } from "vitest";

import { createUser } from "@/lib/auth";
import {
  connections,
  GitHubToken,
  openToken,
  resealTokens,
  revokeToken,
  saveToken,
} from "@/lib/credentials";
import { query } from "@/lib/db";

const keyOf = (name: string) => Buffer.alloc(32, name).toString("base64");
const env = vi.hoisted(() => ({
  SECRETS_KEY: undefined as string | undefined,
  SECRETS_KEY_PREVIOUS: undefined as string | undefined,
}));
vi.mock("@/lib/env", async (original) => {
  const actual = await original<typeof import("@/lib/env")>();
  return {
    ...actual,
    get SECRETS_KEY() {
      return env.SECRETS_KEY;
    },
    get SECRETS_KEY_PREVIOUS() {
      return env.SECRETS_KEY_PREVIOUS;
    },
  };
});

const TOKEN = `github_pat_${"a1B2".repeat(8)}`;
const add = async (name: string) =>
  (await createUser({ name, kind: "person", role: "agent" })).id;
const rows = () =>
  query<{ sealed: string; key: string }>(
    "select * from credentials order by created_at",
  );

beforeEach(async () => {
  await query("delete from users");
  env.SECRETS_KEY = keyOf("one");
  env.SECRETS_KEY_PREVIOUS = undefined;
});

describe("a person's token", () => {
  it("is unreadable in its row, and opens for its user", async () => {
    const ana = await add("Ana");
    await saveToken(ana, "github", TOKEN);
    const [row] = await rows();
    const stored = JSON.stringify(row);
    expect(stored).not.toContain(TOKEN);
    expect(Buffer.from(row.sealed, "base64").toString("latin1")).not.toContain(
      "a1B2",
    );
    expect(stored).not.toContain(env.SECRETS_KEY);
    expect(await openToken(ana, "github")).toBe(TOKEN);
    expect(await openToken(await add("Bo"), "github")).toBeUndefined();
  });

  it("seals differently each time, and replaces the one before", async () => {
    const ana = await add("Ana");
    await saveToken(ana, "github", TOKEN);
    const [first] = await rows();
    await saveToken(ana, "github", TOKEN);
    const after = await rows();
    expect(after).toHaveLength(1);
    expect(after[0].sealed).not.toBe(first.sealed);
  });

  it("doesn't open from a row that was changed, or moved to someone else", async () => {
    const [ana, bo] = [await add("Ana"), await add("Bo")];
    await saveToken(ana, "github", TOKEN);
    await query(
      `insert into credentials (user_id, provider, sealed, key)
       select $1, provider, sealed, key from credentials`,
      [bo],
    );
    await expect(openToken(bo, "github")).rejects.toThrow();

    const [{ sealed }] = await rows();
    const changed = Buffer.from(sealed, "base64");
    changed[changed.length - 1] ^= 1;
    await query("update credentials set sealed = $1 where user_id = $2", [
      changed.toString("base64"),
      ana,
    ]);
    await expect(openToken(ana, "github")).rejects.toThrow();
  });

  it("is gone once revoked, or once its user is", async () => {
    const [ana, bo] = [await add("Ana"), await add("Bo")];
    await saveToken(ana, "github", TOKEN);
    await saveToken(bo, "github", TOKEN);
    expect([...(await connections("github")).keys()].sort()).toEqual(
      [ana, bo].sort(),
    );
    expect(await revokeToken(ana, "github")).toBe(true);
    expect(await revokeToken(ana, "github")).toBe(false);
    expect(await openToken(ana, "github")).toBeUndefined();
    await query("delete from users where id = $1", [bo]);
    expect(await rows()).toEqual([]);
  });

  it("can't be kept without a key", async () => {
    const ana = await add("Ana");
    env.SECRETS_KEY = undefined;
    await expect(saveToken(ana, "github", TOKEN)).rejects.toThrow(
      "SECRETS_KEY is not set.",
    );
  });
});

describe("a rotation", () => {
  it("opens with the previous key, reseals with the new, and can run again", async () => {
    const [ana, bo] = [await add("Ana"), await add("Bo")];
    await saveToken(ana, "github", TOKEN);
    env.SECRETS_KEY_PREVIOUS = env.SECRETS_KEY;
    env.SECRETS_KEY = keyOf("two");
    // During it, old tokens open and new ones use the new key.
    expect(await openToken(ana, "github")).toBe(TOKEN);
    await saveToken(bo, "github", TOKEN);

    expect(await resealTokens()).toEqual({ moved: 1, unopened: 0 });
    expect(await resealTokens()).toEqual({ moved: 0, unopened: 0 });

    env.SECRETS_KEY_PREVIOUS = undefined;
    expect(await openToken(ana, "github")).toBe(TOKEN);
    expect(await openToken(bo, "github")).toBe(TOKEN);
  });

  it("counts what no key here opens, and leaves it for the right key", async () => {
    const ana = await add("Ana");
    await saveToken(ana, "github", TOKEN);
    const old = env.SECRETS_KEY;
    env.SECRETS_KEY = keyOf("two");
    expect(await resealTokens()).toEqual({ moved: 0, unopened: 1 });
    await expect(openToken(ana, "github")).rejects.toThrow("No key here opens");
    env.SECRETS_KEY_PREVIOUS = old;
    expect(await resealTokens()).toEqual({ moved: 1, unopened: 0 });
  });
});

describe("GitHubToken", () => {
  it("takes GitHub's two kinds, and nothing else", () => {
    expect(GitHubToken.parse(` ${TOKEN}\n`)).toBe(TOKEN);
    for (const wrong of ["", "wb_abc", "github_pat_", `x${TOKEN}`, null]) {
      expect(GitHubToken.safeParse(wrong).success).toBe(false);
    }
  });
});
