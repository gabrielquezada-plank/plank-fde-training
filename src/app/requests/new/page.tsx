import { FileText } from "lucide-react";
import type { Metadata } from "next";

import { RequestForm } from "@/app/requests/new/_components/request-form";
import { FileUpload } from "@/components/file-upload";
import { SiteHeader } from "@/components/site-header";
import { ACCEPT } from "@/lib/files";
import { Track } from "@/lib/analytics";
import { submitDocument } from "@/lib/request-actions";
import { PRIORITIES, PRIORITY_LABELS } from "@/lib/request-model";
import { TEAM_LABELS, TEAMS } from "@/lib/requests";
import { SignedIn } from "@/components/signed-in";

// Filing from a document classifies and extracts it: 2 model calls, more on
// a retry. This sets the time limit for the page's Server Actions.
export const maxDuration = 120;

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
        <SignedIn role="agent">
          <div className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-xl border p-6">
            <div>
              <h2 className="font-medium">File it from a document</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                An invoice, email, letter, form, job posting or contract as a
                PDF, a Word file or an image. WorkBot reads it and files the
                request for the right team.
              </p>
            </div>
            <FileUpload
              action={submitDocument}
              name="document"
              accept={ACCEPT}
              icon={<FileText aria-hidden />}
              label="File it from a document"
              busyLabel="Reading the document…"
            />
          </div>
          <div className="mt-8">
            <RequestForm
              teams={TEAMS.map((value) => ({
                value,
                label: TEAM_LABELS[value],
              }))}
              priorities={PRIORITIES.map((value) => ({
                value,
                label: PRIORITY_LABELS[value],
              }))}
              defaultPriority="normal"
            />
          </div>
        </SignedIn>
      </main>
    </>
  );
}
