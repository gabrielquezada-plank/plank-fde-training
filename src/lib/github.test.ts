import { beforeEach, describe, expect, it } from "vitest";

import { query } from "@/lib/db";
import { fakeGitHub, fakeIssue } from "@/lib/fake-github";
import { githubTools, signature } from "@/lib/github";
import { withMcp } from "@/lib/mcp";
import { once, pullTickets } from "@/lib/tickets";
import { employeeTools } from "@/lib/tools";

const REPO = "fieldstone/tickets";

function setup(issues = [fakeIssue(1, "2026-12-20T10:00:00Z")]) {
  const github = fakeGitHub(REPO, issues);
  const [find, file, comment] = githubTools(github.connect, REPO);
  const writes = () =>
    github.calls.filter(
      (c) => c.tool === "issue_write" || c.tool === "add_issue_comment",
    );
  return { github, find, file, comment, writes };
}

const filing = (key = "REQ-88", extra: object = {}) => ({
  title: "Warehouse lights out in aisle 4",
  body: "The lights in aisle 4 have been out since Monday.",
  key,
  ...extra,
});

/** Backdates a claim's latest attempt, as a crash would leave it. */
const staleClaim = (kind: string, key: string) =>
  query(
    `update filings set claimed_at = now() - interval '6 minutes'
     where kind = $1 and key = $2`,
    [kind, key],
  );

beforeEach(async () => {
  await query("delete from tickets");
  await query("delete from syncs");
  await query("delete from filings");
  await query("delete from contacts");
});

describe("find_ticket", () => {
  it("finds tickets in the copy by words, and says when nothing matches", async () => {
    const { github, find } = setup([
      fakeIssue(1, "2026-12-20T10:00:00Z", {
        title: "Warehouse lights out",
      }),
      fakeIssue(2, "2026-12-21T10:00:00Z", { title: "Return label missing" }),
    ]);
    await withMcp(github.connect, (mcp) => pullTickets(mcp, REPO));

    expect(await find.run({ words: "warehouse lights" })).toBe(
      "#1 [open] Warehouse lights out (team operations, set by rule route-operations): https://github.com/fieldstone/tickets/issues/1",
    );
    expect(await find.run({ words: "forklift" })).toBe(
      'No ticket matches "forklift".',
    );
  });
});

describe("find_contact", () => {
  it("finds a contact by any of its fields, and says when nothing matches", async () => {
    const { github } = setup([
      fakeIssue(1, "2026-12-20T10:00:00Z", { assignees: ["dana"] }),
    ]);
    await withMcp(github.connect, (mcp) => pullTickets(mcp, REPO));
    const findContact = githubTools(github.connect, REPO).find(
      (t) => t.name === "find_contact",
    )!;

    expect(await findContact.run({ words: "dana" })).toBe(
      "dana | seen in tickets",
    );
    expect(await findContact.run({ words: "nobody" })).toBe(
      'No contact matches "nobody".',
    );
  });
});

describe("file_ticket", () => {
  it("files nothing on a dry run", async () => {
    const { file, writes } = setup();

    const reply = await file.run(filing("REQ-88", { dry_run: true }));

    expect(reply).toMatch(/^Dry run, nothing filed\./);
    expect(reply).toContain("Filed by WorkBot (REQ-88).");
    expect(writes()).toEqual([]);
    expect(await query("select * from filings")).toEqual([]);
  });

  it("files once per key, with the key in the body's last line", async () => {
    const { github, file, writes } = setup();

    expect(await file.run(filing())).toBe(
      "Filed ticket #2: https://github.com/fieldstone/tickets/issues/2",
    );
    expect(await file.run(filing())).toBe(
      "Already done under REQ-88, not repeated: #2, https://github.com/fieldstone/tickets/issues/2",
    );

    expect(writes()).toHaveLength(1);
    expect(writes()[0].args).toMatchObject({
      method: "create",
      owner: "fieldstone",
      repo: "tickets",
      title: "Warehouse lights out in aisle 4",
    });
    expect(github.issues.at(-1)!.body.split("\n").at(-1)).toBe(
      "Filed by WorkBot (REQ-88).",
    );
  });

  it("makes one issue from 2 filings at once under one key", async () => {
    const { github, file, writes } = setup();
    github.slow(50);

    const replies = await Promise.all([file.run(filing()), file.run(filing())]);

    expect(writes()).toHaveLength(1);
    expect(replies.sort()).toEqual([
      "A write under REQ-88 is in progress. Don't retry now; check with find_ticket in a few minutes.",
      "Filed ticket #2: https://github.com/fieldstone/tickets/issues/2",
    ]);
  });

  it("gives the key back when the write fails before it's made, so a retry files", async () => {
    const { github, file } = setup();
    github.fail("before");

    await expect(file.run(filing())).rejects.toThrow("Server error");
    expect(await query("select * from filings")).toEqual([]);

    expect(await file.run(filing())).toBe(
      "Filed ticket #2: https://github.com/fieldstone/tickets/issues/2",
    );
    expect(github.issues).toHaveLength(2);
  });

  it("finds the issue a write made when its response was lost, and doesn't make it again", async () => {
    const { github, file } = setup();
    github.fail("after");

    expect(await file.run(filing())).toBe(
      "Already done under REQ-88, not repeated: #2, https://github.com/fieldstone/tickets/issues/2",
    );
    expect(await file.run(filing())).toMatch(/^Already done under REQ-88/);
    expect(github.issues).toHaveLength(2);
  });

  it("says a fresh claim is in flight, and takes a stale one over", async () => {
    const { github, file } = setup();
    await query(`insert into filings (kind, key) values ('ticket', 'REQ-88')`);

    expect(await file.run(filing())).toMatch(
      /^A write under REQ-88 is in progress/,
    );
    expect(github.issues).toHaveLength(1);

    await staleClaim("ticket", "REQ-88");
    expect(await file.run(filing())).toBe(
      "Filed ticket #2: https://github.com/fieldstone/tickets/issues/2",
    );
    expect(github.issues).toHaveLength(2);
  });

  it("finds a crashed filing that reached GitHub instead of filing again", async () => {
    const { github, file, writes } = setup([
      fakeIssue(1, "2026-12-20T10:00:00Z"),
      fakeIssue(7, "2026-12-22T09:30:00Z", {
        body: `Lights out.\n\n${signature("ticket", "REQ-88")}`,
      }),
    ]);
    // The crash: claimed an hour after the issue was made, then nothing.
    await query(
      `insert into filings (kind, key, created_at, claimed_at)
       values ('ticket', 'REQ-88', '2026-12-22T10:30:00Z', now() - interval '6 minutes')`,
    );

    expect(await file.run(filing())).toBe(
      "Already done under REQ-88, not repeated: #7, https://github.com/fieldstone/tickets/issues/7",
    );
    expect(writes()).toEqual([]);
    // The look reached back an hour before the first claim.
    expect(
      github.calls.find((c) => c.tool === "list_issues")?.args,
    ).toMatchObject({ since: "2026-12-22T09:30:00.000Z" });
  });
});

describe("once", () => {
  it("keeps the claim when a write times out, so a retry can't duplicate it", async () => {
    const write = async () => {
      throw new Error("Request timed out");
    };
    const find = async () => null;

    await expect(once("ticket", "REQ-91", write, find)).rejects.toThrow(
      "timed out",
    );

    expect(await once("ticket", "REQ-91", write, find)).toEqual({
      outcome: "in_flight",
    });
  });
});

describe("comment_on_ticket", () => {
  it("comments once per key, even under a key a filing used", async () => {
    const { github, file, comment } = setup();
    await file.run(filing());
    const text = { number: 1, text: "Facilities is on it.", key: "REQ-88" };

    expect(await comment.run(text)).toBe(
      "Commented on ticket #1: https://github.com/fieldstone/tickets/issues/1#issuecomment-1",
    );
    expect(await comment.run(text)).toMatch(/^Already done under REQ-88/);
    expect(github.comments).toHaveLength(1);
    expect(github.comments[0].body.split("\n").at(-1)).toBe(
      "Commented by WorkBot (REQ-88).",
    );
  });

  it("finds a comment whose response was lost, reading the comments", async () => {
    const { github, comment } = setup();
    github.fail("after");

    expect(
      await comment.run({ number: 1, text: "Fixed.", key: "REQ-90" }),
    ).toBe(
      "Already done under REQ-90, not repeated: #1, https://github.com/fieldstone/tickets/issues/1#issuecomment-1",
    );
    expect(github.comments).toHaveLength(1);
  });

  it("adds nothing on a dry run", async () => {
    const { github, comment } = setup();

    expect(
      await comment.run({ number: 1, text: "x", key: "REQ-1", dry_run: true }),
    ).toMatch(/^Dry run, nothing added\./);
    expect(github.comments).toEqual([]);
  });
});

describe("employeeTools", () => {
  it("adds the 3 ticket tools only when tickets are configured", () => {
    const names = (tickets: boolean) =>
      employeeTools(undefined, tickets).map((t) => t.name);
    expect(names(false)).not.toContain("find_ticket");
    // githubTools reads GITHUB_REPO, unset in tests; the tools are checked above.
    expect(() => names(true)).toThrow("GITHUB_REPO is not set.");
  });
});
