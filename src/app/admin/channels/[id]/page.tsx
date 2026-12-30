import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Transcript } from "@/app/admin/channels/_components/transcript";

export const metadata: Metadata = {
  title: "Conversation · Admin",
  description: "One conversation that a phone or Slack took part in.",
};

export default function AdminConversationPage({
  params,
}: PageProps<"/admin/channels/[id]">) {
  return (
    <>
      <Link
        href="/admin/channels"
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        ← Channels
      </Link>
      <div className="mt-6">
        <Suspense
          fallback={
            <p className="text-sm text-muted-foreground">
              Loading the conversation…
            </p>
          }
        >
          {params.then(({ id }) => (
            <Transcript id={id} />
          ))}
        </Suspense>
      </div>
    </>
  );
}
