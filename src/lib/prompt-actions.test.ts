import { beforeEach, describe, expect, it, vi } from "vitest";

import { query } from "@/lib/db";
import { addPromptVersion, saveSplit } from "@/lib/prompt-actions";
import { promptOf, versions } from "@/lib/prompts";
import { PROMPT_NAME, SYSTEM_PROMPT } from "@/lib/system-prompt";

vi.mock("@/lib/auth", async () =>
  (await import("@/lib/fixtures/signed-in")).signedIn(),
);

vi.mock("next/cache", async (original) => ({
  ...(await original<typeof import("next/cache")>()),
  refresh: vi.fn(),
}));

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};

const shares = async () =>
  (await versions(PROMPT_NAME)).map((v) => [v.version, v.share]);

beforeEach(async () => {
  await query("delete from prompts where name = $1", [PROMPT_NAME]);
  await promptOf(PROMPT_NAME, "seed", SYSTEM_PROMPT);
});

describe("addPromptVersion", () => {
  it("adds a version with no traffic", async () => {
    const state = await addPromptVersion(
      {},
      form({ note: "Shorter answers", text: "You are WorkBot. Be brief." }),
    );

    expect(state).toEqual({ saved: true });
    expect(await versions(PROMPT_NAME)).toMatchObject([
      { version: 2, note: "Shorter answers", share: 0 },
      { version: 1, share: 100 },
    ]);
  });

  it("says what's missing", async () => {
    expect(
      await addPromptVersion({}, form({ note: "", text: "Text." })),
    ).toEqual({ error: "Say what changed." });
    expect(await addPromptVersion({}, form({ note: "x", text: " " }))).toEqual({
      error: "Write the prompt.",
    });
    expect(await versions(PROMPT_NAME)).toHaveLength(1);
  });
});

describe("saveSplit", () => {
  beforeEach(async () => {
    await addPromptVersion({}, form({ note: "Two", text: "Version two." }));
  });

  it("saves a 50/50 split, then rolls back with 100 to version 1", async () => {
    expect(
      await saveSplit({}, form({ "share-1": "50", "share-2": "50" })),
    ).toEqual({ saved: true });
    expect(await shares()).toEqual([
      [2, 50],
      [1, 50],
    ]);

    await saveSplit({}, form({ "share-1": "100", "share-2": "0" }));
    expect(await shares()).toEqual([
      [2, 0],
      [1, 100],
    ]);
  });

  it("refuses a split that doesn't add up to 100, and keeps the old one", async () => {
    expect(
      await saveSplit({}, form({ "share-1": "50", "share-2": "40" })),
    ).toEqual({
      error: "The shares add up to 90. They must add up to 100.",
    });
    expect(await shares()).toEqual([
      [2, 0],
      [1, 100],
    ]);
  });

  it("names a version that doesn't exist", async () => {
    expect(
      await saveSplit({}, form({ "share-1": "50", "share-9": "50" })),
    ).toEqual({ error: "workbot/system has no version 9." });
  });

  it("refuses a share that isn't a whole number from 0 to 100", async () => {
    expect(
      await saveSplit({}, form({ "share-1": "50.5", "share-2": "49.5" })),
    ).toEqual({
      error: "Version 1's share must be a whole number from 0 to 100.",
    });
  });
});
