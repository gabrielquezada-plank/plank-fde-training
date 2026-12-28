"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { addVersion, NewVersion, PromptError, setShares } from "@/lib/prompts";
import { PROMPT_NAME } from "@/lib/system-prompt";
import { requireUser } from "@/lib/auth";

/** What a prompts form returns: an error to show in place, or nothing. */
export type PromptState = { error?: string; saved?: boolean };

const firstIssue = (error: z.ZodError) =>
  error.issues[0]?.message ?? "That isn't valid.";

/**
 * Saves the split for the chat's prompt from the form's share-<version>
 * fields. The shares must add up to 100; giving version 1 all of them rolls
 * back.
 */
export async function saveSplit(
  _state: PromptState,
  form: FormData,
): Promise<PromptState> {
  await requireUser("admin");
  const shares: Record<string, number> = {};
  for (const [key, value] of form.entries()) {
    const version = /^share-(\d+)$/.exec(key)?.[1];
    if (!version) continue;
    const share = Number(typeof value === "string" ? value.trim() || 0 : NaN);
    if (!Number.isInteger(share) || share < 0 || share > 100) {
      return {
        error: `Version ${version}'s share must be a whole number from 0 to 100.`,
      };
    }
    shares[version] = share;
  }
  try {
    await setShares(PROMPT_NAME, shares);
  } catch (error) {
    if (error instanceof z.ZodError) return { error: firstIssue(error) };
    if (error instanceof PromptError) return { error: error.message };
    console.error("saveSplit:", error);
    return { error: "WorkBot couldn't save the split. Try again." };
  }
  refresh();
  return { saved: true };
}

/** Adds a version of the chat's prompt from the form, with no traffic. */
export async function addPromptVersion(
  _state: PromptState,
  form: FormData,
): Promise<PromptState> {
  await requireUser("admin");
  const input = NewVersion.safeParse({
    text: form.get("text") ?? "",
    note: form.get("note") ?? "",
  });
  if (!input.success) return { error: firstIssue(input.error) };
  try {
    await addVersion(PROMPT_NAME, input.data.text, input.data.note);
  } catch (error) {
    console.error("addPromptVersion:", error);
    return { error: "WorkBot couldn't add the version. Try again." };
  }
  refresh();
  return { saved: true };
}
