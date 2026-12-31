import type { Metadata } from "next";

import { SiteHeader } from "@/components/site-header";
import { VoiceLine } from "@/components/voice-line";
import { customer } from "@/lib/customer";
import { REALTIME_URL } from "@/lib/env";
import { TEAM_LABELS } from "@/lib/requests";
import { SignedIn } from "@/components/signed-in";

export const metadata: Metadata = {
  title: "Voice line",
  description: `Say what happened: ${customer.assistant} asks what it needs to know and files the request.`,
};

export default function VoicePage() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-5xl px-6 py-16">
        <div className="flex max-w-2xl flex-col gap-6">
          <div className="flex flex-col gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">
              Voice line
            </h1>
            <p className="text-sm text-muted-foreground">
              Say what happened. {customer.assistant} asks what it needs to
              know, files the request, and tells you where it went. You can talk
              over it.
            </p>
          </div>
          <SignedIn role="agent">
            <VoiceLine
              assistant={customer.assistant}
              teamLabels={TEAM_LABELS}
              live={Boolean(REALTIME_URL)}
            />
          </SignedIn>
        </div>
      </main>
    </>
  );
}
