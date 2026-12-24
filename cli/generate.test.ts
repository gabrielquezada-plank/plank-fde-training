import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { differences, readEntities, write } from "./generate";

/** A folder with the vendor description and an empty src/. */
function root() {
  const dir = mkdtempSync(path.join(tmpdir(), "generate-"));
  mkdirSync(path.join(dir, "src"));
  mkdirSync(path.join(dir, "content/entities"), { recursive: true });
  cpSync(
    "content/entities/vendor.json",
    path.join(dir, "content/entities/vendor.json"),
  );
  return dir;
}

describe("pnpm generate", () => {
  it("writes the files a description asks for, and then finds no difference", async () => {
    const dir = root();
    expect(await differences(dir)).toContain(
      "src/lib/entities/vendor.ts is missing.",
    );

    await write(dir);

    expect(existsSync(path.join(dir, "src/app/admin/vendors/page.tsx"))).toBe(
      true,
    );
    expect(await differences(dir)).toEqual([]);
  });

  it("fails the check on a hand edit to a generated file", async () => {
    const dir = root();
    await write(dir);
    const file = path.join(dir, "src/app/api/admin/vendors/route.ts");
    writeFileSync(file, `${readFileSync(file, "utf8")}// a hand edit\n`);

    expect(await differences(dir)).toEqual([
      "src/app/api/admin/vendors/route.ts differs from its description.",
    ]);
  });

  it("removes the files of a description that is gone, and the check names them first", async () => {
    const dir = root();
    await write(dir);
    const old = path.join(dir, "content/entities/vendor.json");
    const vendor = JSON.parse(readFileSync(old, "utf8"));
    writeFileSync(old, JSON.stringify({ ...vendor, access: "customer" }));

    expect(await differences(dir)).toContain(
      "src/app/api/admin/vendors/route.ts has no description.",
    );
    const changed = await write(dir);

    expect(changed).toContain("removed src/app/admin/vendors/page.tsx");
    expect(existsSync(path.join(dir, "src/app/vendors/page.tsx"))).toBe(true);
    expect(await differences(dir)).toEqual([]);
  });

  it("refuses an invalid description, naming its file", () => {
    const dir = root();
    writeFileSync(
      path.join(dir, "content/entities/vendor.json"),
      JSON.stringify({
        name: "vendor",
        plural: "vendors",
        label: "V",
        access: "employee",
        fields: [],
      }),
    );
    expect(() => readEntities(path.join(dir, "content/entities"))).toThrow(
      /content\/entities\/vendor\.json is invalid/,
    );
  });
});
