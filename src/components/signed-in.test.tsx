import type { ReactNode } from "react";
import { prerender } from "react-dom/static";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Prompts } from "@/app/admin/prompts/_components/prompts";
import { AdminRequests } from "@/app/admin/requests/_components/admin-requests";
import { RequestDetail } from "@/app/requests/[id]/_components/request-detail";
import { SiteHeader } from "@/components/site-header";
import { Allowed } from "@/components/signed-in";
import { query } from "@/lib/db";
import type { Role, User } from "@/lib/roles";
import { createRequest } from "@/lib/requests";

// The page as each role sees it. The checks behind it are auth.test.ts's.
const caller = vi.hoisted(() => ({ role: undefined as string | undefined }));
vi.mock("@/lib/auth", async (original) => {
  const user = async () =>
    caller.role && ({ name: "Ana", role: caller.role } as User);
  return {
    ...(await original<typeof import("@/lib/auth")>()),
    currentUser: user,
    requireUser: user,
  };
});
vi.mock("@/lib/analytics", () => ({ track: async () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/",
}));

const as = async (role: Role | undefined, node: ReactNode) => {
  caller.role = role;
  const { prelude } = await prerender(node);
  return new Response(prelude).text();
};

beforeEach(async () => {
  await query("delete from requests");
});

describe("what each role is offered", () => {
  it("Allowed shows a control from its role up", async () => {
    const node = (
      <Allowed role="agent" fallback="no">
        yes
      </Allowed>
    );
    expect(await as(undefined, node)).toContain("no");
    expect(await as("viewer", node)).toContain("no");
    expect(await as("agent", node)).toContain("yes");
    expect(await as("admin", node)).toContain("yes");
  });

  it("a viewer reads a request; an agent also works on it", async () => {
    const { id } = await createRequest({
      title: "Fix the door",
      details: "It sticks.",
      team: "support",
    });
    const viewer = await as("viewer", <RequestDetail id={id} />);
    expect(viewer).toContain("Fix the door");
    expect(viewer).not.toMatch(/<(form|button)/);
    const agent = await as("agent", <RequestDetail id={id} />);
    for (const control of ["Move to", "Investigate", "Attach a recording"]) {
      expect(agent).toContain(control);
    }
  });

  it("only an admin deletes requests and changes prompts", async () => {
    await createRequest({ title: "Old", details: "Done.", team: "support" });
    expect(await as("agent", <AdminRequests />)).not.toContain("Delete");
    expect(await as("admin", <AdminRequests />)).toContain("Delete");
    expect(await as("agent", <Prompts />)).not.toMatch(/<button|<textarea/);
    expect(await as("admin", <Prompts />)).toContain("Save the split");
  });

  it("the header names the user, or offers to sign in", async () => {
    const out = await as(undefined, <SiteHeader />);
    expect(out).toContain('href="/sign-in"');
    const viewer = await as("viewer", <SiteHeader />);
    expect(viewer).toMatch(/Ana[\s\S]*Sign out/);
    expect(viewer.split("Ana")[0].split("<nav").at(-1)).not.toContain("/voice");
  });
});
