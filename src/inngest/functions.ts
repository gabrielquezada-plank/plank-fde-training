import type { InngestFunction } from "inngest";

/**
 * Every function the app serves at /api/inngest. The engine learns this list
 * from the route, so a function missing here never runs.
 */
export const functions: InngestFunction.Any[] = [];
