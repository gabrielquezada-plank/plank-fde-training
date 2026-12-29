import type { Metadata } from "next";
import { Suspense } from "react";

import { Replies } from "@/app/admin/channels/_components/replies";
import { settings } from "@/lib/customer";

export const metadata: Metadata = {
  title: "Channels · Admin",
  description: "The replies sent to phones, and what happened to each.",
};

export default function AdminChannelsPage() {
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Channels</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        The last 100 replies to SMS and WhatsApp messages, and what happened to
        each. A reply is deleted after {settings.retentionDays.messages} days.
      </p>
      <div className="mt-6">
        {/* The replies render on each request; the fallback is in the static shell. */}
        <Suspense
          fallback={
            <p className="text-sm text-muted-foreground">
              Loading the replies…
            </p>
          }
        >
          <Replies />
        </Suspense>
      </div>
    </>
  );
}
