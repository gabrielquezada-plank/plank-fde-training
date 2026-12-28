import { withTrace } from "@/lib/caller";
import type { Role } from "@/lib/roles";
import type { Tool } from "@/lib/tool";

/**
 * Tools as a caller with the role runs them; undefined is the public. A test
 * that needs a tool to run acts as someone who may: it never lowers the
 * tool's access.
 */
export const actingAs = (role: Role | undefined, tools: Tool[]): Tool[] =>
  tools.map((t) => ({
    ...t,
    run: (input) => withTrace({ role }, () => t.run(input)),
  }));
