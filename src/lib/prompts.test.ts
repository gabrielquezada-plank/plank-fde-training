import { beforeEach, describe, expect, it } from "vitest";

import { query } from "@/lib/db";
import {
  addVersion,
  bucketOf,
  fnv1a,
  pick,
  promptOf,
  setShares,
  versions,
} from "@/lib/prompts";

const NAME = "test/system";
const SEED = "You are a test prompt.";

beforeEach(async () => {
  await query("delete from prompts where name = $1", [NAME]);
});

describe("fnv1a", () => {
  it("matches the published 32-bit test vectors", () => {
    expect(fnv1a("")).toBe(0x811c9dc5);
    expect(fnv1a("a")).toBe(0xe40c292c);
    expect(fnv1a("foobar")).toBe(0xbf9cf968);
  });
});

describe("promptOf", () => {
  it("seeds version 1 from the code, with all the traffic", async () => {
    const prompt = await promptOf(NAME, "visitor-1", SEED);

    expect(prompt).toMatchObject({
      version: 1,
      text: SEED,
      share: 100,
      note: "Seeded from the code",
      label: "test/system@1",
    });
    expect(await versions(NAME)).toHaveLength(1);
  });

  it("seeds only once when 2 first requests arrive at once", async () => {
    const [a, b] = await Promise.all([
      promptOf(NAME, "visitor-1", SEED),
      promptOf(NAME, "visitor-2", SEED),
    ]);

    expect(a.version).toBe(1);
    expect(b.version).toBe(1);
    expect(await versions(NAME)).toHaveLength(1);
  });

  it("keeps the seed once a version exists, even if the code changes", async () => {
    await promptOf(NAME, "visitor-1", SEED);
    const prompt = await promptOf(NAME, "visitor-1", "A different seed.");
    expect(prompt.text).toBe(SEED);
  });

  it("puts the same tenant on the same version every time", async () => {
    await promptOf(NAME, "seed", SEED);
    await addVersion(NAME, "Version two.", "A change");
    await setShares(NAME, { 1: 50, 2: 50 });

    const first = await promptOf(NAME, "visitor-42", SEED);
    for (let i = 0; i < 5; i++) {
      expect((await promptOf(NAME, "visitor-42", SEED)).version).toBe(
        first.version,
      );
    }
  });

  it("splits 200 tenants on a 50/50 split with more than 60 on each version", async () => {
    await promptOf(NAME, "seed", SEED);
    await addVersion(NAME, "Version two.", "A change");
    await setShares(NAME, { 1: 50, 2: 50 });
    const all = await versions(NAME);

    const counts = { 1: 0, 2: 0 } as Record<number, number>;
    for (let i = 0; i < 200; i++) {
      counts[pick(all, bucketOf(crypto.randomUUID()))!.version]++;
    }

    expect(counts[1]).toBeGreaterThan(60);
    expect(counts[2]).toBeGreaterThan(60);
  });

  it("rolls back when version 1 gets all the traffic again", async () => {
    await promptOf(NAME, "seed", SEED);
    await addVersion(NAME, "Version two.", "A change");
    await setShares(NAME, { 2: 100 });
    expect((await promptOf(NAME, "visitor-1", SEED)).version).toBe(2);

    await setShares(NAME, { 1: 100 });

    expect((await promptOf(NAME, "visitor-1", SEED)).label).toBe(
      "test/system@1",
    );
    expect((await versions(NAME)).map((v) => [v.version, v.share])).toEqual([
      [2, 0],
      [1, 100],
    ]);
  });
});

describe("addVersion", () => {
  it("adds the next version with no traffic", async () => {
    await promptOf(NAME, "visitor-1", SEED);

    const added = await addVersion(NAME, "  Version two.  ", "A change");

    expect(added).toMatchObject({
      version: 2,
      text: "Version two.",
      note: "A change",
      share: 0,
    });
    // Without traffic, nobody gets it yet.
    expect((await promptOf(NAME, "visitor-1", SEED)).version).toBe(1);
  });

  it("numbers 2 versions added at once one after the other", async () => {
    await promptOf(NAME, "visitor-1", SEED);
    const added = await Promise.all([
      addVersion(NAME, "Two.", "a"),
      addVersion(NAME, "Three.", "b"),
    ]);
    expect(added.map((v) => v.version).sort()).toEqual([2, 3]);
  });

  it("refuses an empty prompt or a missing note", async () => {
    await expect(addVersion(NAME, "  ", "A change")).rejects.toThrow(
      "Write the prompt.",
    );
    await expect(addVersion(NAME, "Text.", "")).rejects.toThrow(
      "Say what changed.",
    );
  });
});

describe("setShares", () => {
  beforeEach(async () => {
    await promptOf(NAME, "seed", SEED);
    await addVersion(NAME, "Version two.", "A change");
  });

  it("refuses a split that doesn't add up to 100, and keeps the old one", async () => {
    await expect(setShares(NAME, { 1: 50, 2: 40 })).rejects.toThrow(
      "The shares add up to 90. They must add up to 100.",
    );
    expect((await versions(NAME)).map((v) => v.share)).toEqual([0, 100]);
  });

  it("refuses a version that doesn't exist", async () => {
    await expect(setShares(NAME, { 1: 50, 3: 50 })).rejects.toThrow(
      "test/system has no version 3.",
    );
  });

  it("refuses a share outside 0 to 100", async () => {
    await expect(setShares(NAME, { 1: 150, 2: -50 })).rejects.toThrow();
  });

  it("gives a version it doesn't name no traffic", async () => {
    await setShares(NAME, { 1: 30, 2: 70 });
    await setShares(NAME, { 2: 100 });
    expect((await versions(NAME)).map((v) => v.share)).toEqual([100, 0]);
  });
});
