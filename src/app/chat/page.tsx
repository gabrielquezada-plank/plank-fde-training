import type { Metadata } from "next";
import { Suspense } from "react";

import { Conversations } from "@/app/chat/_components/conversations";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = { title: "Chat" };

export default function ChatPage() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto flex h-[calc(100dvh-4rem)] w-full max-w-5xl flex-col px-6 py-6">
        {/* The conversations render on each request; the fallback is in the static shell. */}
        <Suspense
          fallback={
            <p className="text-sm text-muted-foreground">Loading chat…</p>
          }
        >
          <Conversations />
        </Suspense>
      </main>
    </>
  );
}
