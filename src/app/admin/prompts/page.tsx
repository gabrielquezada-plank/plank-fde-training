import type { Metadata } from "next";
import { Suspense } from "react";

import { Prompts } from "@/app/admin/prompts/_components/prompts";

export const metadata: Metadata = {
  title: "Prompts · Admin",
  description: "The chat's system prompt, one version at a time.",
};

export default function AdminPromptsPage() {
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Prompts</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        The chat&apos;s system prompt, one version at a time. Each version gets
        a share of the chat&apos;s traffic; to roll back, give the old version
        its traffic back.
      </p>
      <div className="mt-6">
        {/* The versions render on each request; the fallback is in the static shell. */}
        <Suspense
          fallback={
            <p className="text-sm text-muted-foreground">
              Loading the prompts…
            </p>
          }
        >
          <Prompts />
        </Suspense>
      </div>
    </>
  );
}
