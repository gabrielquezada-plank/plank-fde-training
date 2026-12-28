import { describe, expect, it } from "vitest";

import { GITHUB_REPO } from "@/lib/env";
import { actingAs } from "@/lib/fixtures/acting-as";
import { githubConnect, githubEnabled, githubTools } from "@/lib/github";
import { withMcp } from "@/lib/mcp";

// Writes to the sandbox repository through GitHub's real MCP server, then
// closes its own issue through issue_write, which no product tool exposes.
// No model calls; it needs GITHUB_TOKEN with Issues write and GITHUB_REPO.
describe("ticket tools live", () => {
  it.runIf(githubEnabled())(
    "files once under a key, repeats it, comments, and closes its issue",
    async () => {
      const [, file, comment] = actingAs("agent", githubTools());
      const key = `LIVE-${Date.now()}`;
      const ticket = {
        title: `WorkBot live test ${key}`,
        body: "A test filing from WorkBot's live test. It closes itself.",
        key,
      };

      const filed = await file.run(ticket);
      console.log(filed);
      const match = filed.match(/^Filed ticket #(\d+): (\S+)$/);
      expect(match).not.toBeNull();
      const number = Number(match![1]);

      const again = await file.run(ticket);
      console.log(again);
      expect(again).toBe(
        `Already done under ${key}, not repeated: #${number}, ${match![2]}`,
      );

      const commented = await comment.run({
        number,
        text: "A test comment from the live test.",
        key,
      });
      console.log(commented);
      expect(commented).toMatch(
        new RegExp(`^Commented on ticket #${number}: \\S+#issuecomment-\\d+$`),
      );

      const [owner, repo] = GITHUB_REPO!.split("/");
      const closed = await withMcp(githubConnect, (mcp) =>
        mcp.call("issue_write", {
          method: "update",
          owner,
          repo,
          issue_number: number,
          state: "closed",
          state_reason: "completed",
        }),
      );
      console.log(`closed: ${closed}`);
      expect(closed).toContain(`/issues/${number}`);
    },
  );
});
