import { APICallError, RetryError } from "ai";
import { NonRetriableError } from "inngest";

import { redact } from "@/lib/redact";

/** The provider's error, which other errors may wrap. */
function providerError(error: unknown): APICallError | undefined {
  for (let depth = 0; error instanceof Error && depth < 5; depth++) {
    if (APICallError.isInstance(error)) return error;
    error = RetryError.isInstance(error) ? error.lastError : error.cause;
  }
}

/**
 * Runs a step's model calls, and ends the run at once on an error the
 * provider marks as not retryable, such as a malformed PDF. Any other error
 * passes, for Inngest to try the step again. The provider's error isn't
 * attached: it holds the whole request, and Inngest keeps what is thrown.
 */
export async function failFast<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const cause = providerError(error);
    if (cause && !cause.isRetryable) {
      throw new NonRetriableError(redact(cause.message));
    }
    throw error;
  }
}
