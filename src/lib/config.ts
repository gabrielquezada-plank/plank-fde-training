import { VERCEL_ENV, VERCEL_GIT_COMMIT_SHA } from "@/lib/env";

/** Where this copy of the app runs. Falls back to "development" on your machine. */
export const environment = VERCEL_ENV || "development";

/**
 * Short SHA of the deployed commit. Falls back to "local" on your machine.
 * `||` rather than `??` so an empty value also falls back.
 */
export const commit = VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || "local";
