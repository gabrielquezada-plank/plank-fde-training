import type { Metadata } from "next";
import { Suspense } from "react";

import { Users } from "@/app/admin/users/_components/users";

export const metadata: Metadata = {
  title: "Users · Admin",
  description: "The people and services that may use WorkBot, and their keys.",
};

export default function AdminUsersPage() {
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Users</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        People sign in with a key; services send theirs with each request. A
        viewer reads, an agent also does the work, and an admin also manages
        prompts, users and deletions.
      </p>
      <div className="mt-6">
        <Suspense
          fallback={
            <p className="text-sm text-muted-foreground">Loading the users…</p>
          }
        >
          <Users />
        </Suspense>
      </div>
    </>
  );
}
