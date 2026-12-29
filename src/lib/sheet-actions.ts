"use server";

import { refresh } from "next/cache";

import type { UploadState } from "@/components/file-upload";
import { requireUser } from "@/lib/auth";
import { formatOf } from "@/lib/files";
import { MAX_SHEET_MB, readSheet, saveSheet, type Sheet } from "@/lib/sheets";
import { SheetProblem } from "@/lib/xlsx";

/** Reads an uploaded Excel file and keeps it. No model reads it. */
export async function uploadSheet(
  _state: UploadState,
  formData: FormData,
): Promise<UploadState> {
  await requireUser("agent");
  const file = formData.get("sheet");
  if (!(file instanceof File) || file.size === 0) {
    return { error: "Choose the Excel file to upload." };
  }
  if (file.size > MAX_SHEET_MB * 1024 * 1024) {
    return { error: `${file.name} is over ${MAX_SHEET_MB} MB.` };
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (formatOf(bytes) !== "xlsx") {
    return { error: `${file.name} isn't an Excel file (.xlsx).` };
  }
  let sheet: Sheet;
  try {
    sheet = readSheet(bytes);
  } catch (error) {
    const problem =
      error instanceof SheetProblem
        ? error.message
        : "is an Excel file WorkBot can't open";
    return { error: `${file.name} ${problem}.` };
  }
  await saveSheet(file.name.trim().slice(0, 200) || "sheet", bytes, sheet);
  refresh();
  return {};
}
