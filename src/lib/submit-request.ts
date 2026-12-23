import { z } from "zod";

import { PostResponse } from "@/app/api/requests/types";
import { RequestDraft } from "@/lib/request-model";

/** What a generated page shows after its form's button runs submit_request. */
export type Submission =
  | { status: "success"; message: string; id: string }
  | {
      status: "error";
      message: string;
      errors: Partial<Record<string, string[]>>;
    };

/**
 * The submit_request action: parses the form's values with the request
 * draft, posts them to /api/requests, and reports the outcome. Invalid
 * values never reach the API; the API checks the team, since the browser
 * doesn't have the customer's teams.
 */
export async function submitRequest(
  params: unknown,
  post: typeof fetch = fetch,
): Promise<Submission> {
  const input = RequestDraft.safeParse(params ?? {});
  if (!input.success) {
    return {
      status: "error",
      message: "Check the highlighted fields and try again.",
      errors: z.flattenError(input.error).fieldErrors,
    };
  }

  let response: Response;
  try {
    response = await post("/api/requests", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input.data),
    });
  } catch {
    return {
      status: "error",
      message: "The request could not be filed. Check your connection.",
      errors: {},
    };
  }

  if (!response.ok) {
    return {
      status: "error",
      message: `The request could not be filed (HTTP ${response.status}).`,
      errors: {},
    };
  }

  // The request reached the server, but a 2xx with an unexpected body (for
  // example a proxy or login page) does not prove it was stored, so the
  // outcome is unconfirmed and the user should check before resubmitting.
  const filed = PostResponse.safeParse(await response.json().catch(() => null));
  if (!filed.success) {
    return {
      status: "error",
      message:
        "WorkBot could not confirm the request was filed. Check the requests list before resubmitting.",
      errors: {},
    };
  }
  return {
    status: "success",
    message: `Filed "${filed.data.title}". It is on the requests list.`,
    id: filed.data.id,
  };
}
