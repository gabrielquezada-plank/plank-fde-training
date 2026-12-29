import { beforeEach, describe, expect, it, vi } from "vitest";

import { ask } from "@/lib/ask-sheet";
import { requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { salesExport, xlsxFrom, xlsxOf } from "@/lib/fixtures/xlsx";
import { hit, TOO_MANY_REQUESTS } from "@/lib/rate-limit";
import { askSheet, uploadSheet } from "@/lib/sheet-actions";
import { listSheets } from "@/lib/sheets";

vi.mock("@/lib/auth", async () => {
  const auth = await (await import("@/lib/fixtures/signed-in")).signedIn();
  return { ...auth, requireUser: vi.fn(auth.requireUser) };
});
vi.mock("next/cache", async (original) => ({
  ...(await original<typeof import("next/cache")>()),
  refresh: vi.fn(),
}));

vi.mock("@/lib/ask-sheet", () => ({ ask: vi.fn() }));
vi.mock("@/lib/rate-limit", async (original) => {
  const limits = await original<typeof import("@/lib/rate-limit")>();
  return { ...limits, hit: vi.fn(limits.hit) };
});

const upload = (bytes: Uint8Array<ArrayBuffer>, name = "sales.xlsx") => {
  const data = new FormData();
  data.append("sheet", new File([bytes], name));
  return uploadSheet({}, data);
};

beforeEach(async () => {
  await query("delete from sheets");
  vi.mocked(ask).mockReset();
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

describe("askSheet", () => {
  const RESULT = {
    answer: "Five.",
    stopped: "answered" as const,
    queries: [],
    dollars: 0.001,
  };
  const question = (id: string, text: string) => {
    const data = new FormData();
    data.append("question", text);
    return askSheet(id, {}, data);
  };
  const uploaded = async () => {
    await upload(salesExport(5));
    return (await listSheets())[0].id;
  };

  it("asks about the stored file's rows, for any viewer", async () => {
    vi.mocked(ask).mockResolvedValue(RESULT);
    const id = await uploaded();
    expect(await question(id, " How many orders? ")).toEqual({
      question: "How many orders?",
      result: RESULT,
    });
    expect(requireUser).toHaveBeenLastCalledWith("viewer");
    const [table, asked] = vi.mocked(ask).mock.calls[0];
    expect(table.rows).toHaveLength(5);
    expect(asked).toBe("How many orders?");
  });

  it("calls no model without a question, a sheet or room in the limit", async () => {
    const id = await uploaded();
    expect((await question(id, " ")).error).toMatch(/Write a question/);
    expect((await question(id, "x".repeat(501))).error).toMatch(/500/);
    const gone = "That sheet is no longer here.";
    expect((await question(crypto.randomUUID(), "Why?")).error).toBe(gone);
    expect((await question("not-an-id", "Why?")).error).toBe(gone);
    vi.mocked(hit).mockResolvedValueOnce({
      ...(await hit("someone")),
      allowed: false,
    });
    expect((await question(id, "Why?")).error).toBe(TOO_MANY_REQUESTS);
    expect(ask).not.toHaveBeenCalled();
  });

  it("keeps the question when the model fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(ask).mockRejectedValue(new Error("overloaded"));
    expect(await question(await uploaded(), "Why?")).toEqual({
      question: "Why?",
      error: "WorkBot couldn't answer just now. Try again.",
    });
  });
});
