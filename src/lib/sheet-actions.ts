"use server";

import { refresh } from "next/cache";

import type { UploadState } from "@/components/file-upload";
import { ask, type SheetAnswer } from "@/lib/ask-sheet";
import { requireUser } from "@/lib/auth";
import { withTrace } from "@/lib/caller";
import { formatOf } from "@/lib/files";
import { hit, TOO_MANY_REQUESTS, userKey } from "@/lib/rate-limit";
import { logError } from "@/lib/redact";
import { modelFor } from "@/lib/routing";
import {
  MAX_SHEET_MB,
  openSheet,
  readSheet,
  saveSheet,
  type Sheet,
} from "@/lib/sheets";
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

export type AskState = {
  question?: string;
  result?: SheetAnswer;
  error?: string;
};

/** The most characters a question takes. */
const MAX_QUESTION = 500;

/**
 * Answers a question about a sheet. Neither the question nor the answer is
 * stored, so they last until the page is loaded again.
 */
export async function askSheet(
  id: string,
  _state: AskState,
  formData: FormData,
): Promise<AskState> {
  const user = await requireUser("viewer");
  const question = String(formData.get("question") ?? "").trim();
  if (!question) return { error: "Write a question about the sheet." };
  if (question.length > MAX_QUESTION) {
    return {
      question,
      error: `Ask in at most ${MAX_QUESTION} characters.`,
    };
  }
  // Checked before the file is read, which takes work too.
  if (!(await hit(userKey(user))).allowed) {
    return { question, error: TOO_MANY_REQUESTS };
  }
  try {
    const sheet = await openSheet(id);
    if (!sheet) return { question, error: "That sheet is no longer here." };
    const { id: userId, role } = user;
    const result = await withTrace(
      { caller: userKey(user), role, userId, name: "sheet-question" },
      () => ask(sheet, question, modelFor("analyze")),
    );
    return { question, result };
  } catch (error) {
    logError("askSheet:", error);
    return {
      question,
      error: "WorkBot couldn't answer just now. Try again.",
    };
  }
}
