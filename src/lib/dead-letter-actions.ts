"use server";

import { refresh } from "next/cache";

import { requireUser } from "@/lib/auth";
import { sendBack } from "@/lib/dead-letters";
import { userKey } from "@/lib/rate-limit";
import { logError } from "@/lib/redact";

export type SendBackState = { error?: string };

/** Runs a dead letter's work again. Only admins, and once for each letter. */
export async function sendLetterBack(id: string): Promise<SendBackState> {
  const user = await requireUser("admin");
  try {
    const error = await sendBack(id, userKey(user));
    if (error) return { error };
  } catch (error) {
    logError("Could not send a letter back:", error);
    return { error: "The workflow engine didn't take it. Try again." };
  }
  refresh();
  return {};
}
