import type { Metadata } from "next";

import { RequestForm } from "@/app/requests/new/_components/request-form";
import { SiteHeader } from "@/components/site-header";
import { Track } from "@/lib/analytics";
import {
  PRIORITIES,
  PRIORITY_LABELS,
  TEAM_LABELS,
  TEAMS,
} from "@/lib/request-model";

export const metadata: Metadata = {
  title: "New request",
  description: "File a request for a team to pick up.",
};

export default function NewRequestPage() {
  return (
    <>
      <SiteHeader />
      <Track event="request_form_viewed" />
      <main className="mx-auto w-full max-w-5xl px-6 py-16">
        <h1 className="text-3xl font-bold tracking-tight">New request</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Describe what you need and which team should pick it up.
        </p>
        <div className="mt-8">
          <RequestForm
            teams={TEAMS.map((value) => ({ value, label: TEAM_LABELS[value] }))}
            priorities={PRIORITIES.map((value) => ({
              value,
              label: PRIORITY_LABELS[value],
            }))}
            defaultPriority="normal"
          />
        </div>
      </main>
    </>
  );
}
