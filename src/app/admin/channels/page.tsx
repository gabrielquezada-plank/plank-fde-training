import type { Metadata } from "next";
import { Suspense } from "react";

import { Overview } from "@/app/admin/channels/_components/overview";
import { Replies } from "@/app/admin/channels/_components/replies";
import { settings } from "@/lib/customer";

export const metadata: Metadata = {
  title: "Channels · Admin",
  description: "What is set up, who wrote, what was said and what was sent.",
};

export default function AdminChannelsPage() {
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Channels</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        SMS, WhatsApp and Slack: what is set up, the conversations they took
        part in, who wrote, and what became of each reply to a phone.
      </p>
      <div className="mt-6 grid gap-10">
        {/* These render on each request; the fallback is in the static shell. */}
        <Suspense
          fallback={
            <p className="text-sm text-muted-foreground">
              Loading the channels…
            </p>
          }
        >
          <Overview />
          <section className="grid gap-3">
            <h2 className="text-xl font-semibold">Replies to phones</h2>
            <p className="text-sm text-muted-foreground">
              The last 100. Each is deleted after{" "}
              {settings.retentionDays.messages} days.
            </p>
            <Replies />
          </section>
        </Suspense>
      </div>
    </>
  );
}
