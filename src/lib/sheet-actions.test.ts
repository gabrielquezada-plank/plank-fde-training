import { beforeEach, describe, expect, it, vi } from "vitest";

import { requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { salesExport, xlsxFrom, xlsxOf } from "@/lib/fixtures/xlsx";
import { uploadSheet } from "@/lib/sheet-actions";
import { listSheets } from "@/lib/sheets";

vi.mock("@/lib/auth", async () => {
  const auth = await (await import("@/lib/fixtures/signed-in")).signedIn();
  return { ...auth, requireUser: vi.fn(auth.requireUser) };
});
vi.mock("next/cache", async (original) => ({
  ...(await original<typeof import("next/cache")>()),
  refresh: vi.fn(),
}));

const upload = (bytes: Uint8Array<ArrayBuffer>, name = "sales.xlsx") => {
  const data = new FormData();
  data.append("sheet", new File([bytes], name));
  return uploadSheet({}, data);
};

beforeEach(async () => {
  await query("delete from sheets");
});

describe("uploadSheet", () => {
  it("keeps an Excel file, whatever its name", async () => {
    expect(await upload(salesExport(5), "sales.png")).toEqual({});
    expect(await listSheets()).toMatchObject([
      { name: "sales.png", rowCount: 5 },
    ]);
  });

  it("refuses a viewer before it reads the file", async () => {
    vi.mocked(requireUser).mockRejectedValueOnce(new Error("forbidden"));
    await expect(upload(salesExport(5))).rejects.toThrow("forbidden");
    expect(requireUser).toHaveBeenLastCalledWith("agent");
    expect(await listSheets()).toEqual([]);
  });

  it("says what is wrong with a file it can't keep", async () => {
    const text = new TextEncoder().encode("Order,Total");
    expect((await upload(text)).error).toMatch(/isn't an Excel file/);
    expect((await upload(xlsxOf("<sheetData>"))).error).toBe(
      "sales.xlsx is an Excel file WorkBot can't open.",
    );
    expect((await upload(xlsxFrom([[1, 2]]))).error).toBe(
      "sales.xlsx has no header row WorkBot can find.",
    );
    expect((await upload(new Uint8Array(4 * 1024 * 1024 + 1))).error).toBe(
      "sales.xlsx is over 4 MB.",
    );
    expect((await uploadSheet({}, new FormData())).error).toMatch(/Choose/);
    expect(await listSheets()).toEqual([]);
  });
});
