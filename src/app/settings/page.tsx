import type { Metadata } from "next";
import { Suspense } from "react";

import { Channels } from "@/app/settings/_components/channels";
import { ClearChats } from "@/app/settings/_components/clear-chats";
import { Connections } from "@/app/settings/_components/connections";
import { Memories } from "@/app/settings/_components/memories";
import { SiteHeader } from "@/components/site-header";
import { currentUser } from "@/lib/auth";
import { customer, settings } from "@/lib/customer";

export const metadata: Metadata = {
  title: "Settings",
  description: `What ${customer.assistant} remembers about you, your saved chats, and ways to delete them.`,
};

/** The chats of whoever is signed in, or the signed-out list. */
async function SavedChats() {
  const user = await currentUser();
  return <ClearChats owner={user?.id} />;
}

export default function SettingsPage() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-3xl px-6 py-12">
        <h1 className="text-3xl font-bold tracking-tight">Settings</h1>
        <p className="mt-2 text-muted-foreground">
          What {customer.assistant} keeps about you, and how to remove it.
        </p>
        <section className="mt-10 grid gap-5">
          <div className="grid gap-1">
            <h2 className="text-xl font-semibold">Memory</h2>
            <p className="text-muted-foreground">
              What {customer.assistant} has learned about you from your
              conversations. It uses this to answer better, and forgets anything
              you ask it to.
            </p>
          </div>
          <Suspense
            fallback={<p className="text-muted-foreground">Loading…</p>}
          >
            <Memories />
          </Suspense>
        </section>
        <Suspense fallback={null}>
          <Connections />
        </Suspense>
        <Suspense fallback={null}>
          <Channels />
        </Suspense>
        <section className="mt-12 grid gap-5">
          <div className="grid gap-1">
            <h2 className="text-xl font-semibold">Chats</h2>
            <p className="text-muted-foreground">
              Your conversations are saved in this browser, with a copy on the
              server that is deleted {settings.retentionDays.conversations} days
              after the last message. Delete one from the list on the chat page,
              or all of them here. Deleting a chat doesn&apos;t forget what{" "}
              {customer.assistant} learned from it; forget that above.
            </p>
          </div>
          <Suspense
            fallback={<p className="text-muted-foreground">Loading…</p>}
          >
            <SavedChats />
          </Suspense>
        </section>
      </main>
    </>
  );
}
