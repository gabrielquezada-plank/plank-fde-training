import type { Metadata } from "next";
import { Suspense } from "react";

import { Memories } from "@/app/settings/_components/memories";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: "Settings",
  description: "What WorkBot remembers about you, and a way to forget it.",
};

export default function SettingsPage() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-2xl px-6 py-16">
        <h1 className="text-3xl font-bold tracking-tight">Settings</h1>
        <section className="mt-8 grid gap-6">
          <div className="grid gap-1">
            <h2 className="text-lg font-semibold">Memory</h2>
            <p className="text-sm text-muted-foreground">
              What WorkBot has learned about you from your conversations. It
              uses this to answer better, and forgets anything you ask it to.
            </p>
          </div>
          <Suspense
            fallback={<p className="text-sm text-muted-foreground">Loading…</p>}
          >
            <Memories />
          </Suspense>
        </section>
      </main>
    </>
  );
}
