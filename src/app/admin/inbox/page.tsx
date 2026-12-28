import { FileUpIcon } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { InboxTable } from "@/app/admin/inbox/_components/inbox-table";
import { Outbox } from "@/app/admin/inbox/_components/outbox";
import { RunRemindersButton } from "@/app/admin/inbox/_components/run-reminders-button";
import { FileUpload } from "@/components/file-upload";
import { ACCEPT } from "@/lib/files";
import { uploadDocuments } from "@/lib/inbox-actions";
import { Allowed } from "@/components/signed-in";

export const metadata: Metadata = {
  title: "Inbox · Admin",
  description:
    "Documents on their way to becoming requests, and what WorkBot would send.",
};

export default function AdminInboxPage() {
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Inbox</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Documents on their way to becoming requests. Each one is a run of the
        approval workflow; a doubtful field pauses it here for you.
      </p>
      <Allowed role="agent">
        <FileUpload
          action={uploadDocuments}
          name="documents"
          accept={ACCEPT}
          multiple
          icon={<FileUpIcon aria-hidden />}
          label="Upload documents"
          busyLabel="Uploading…"
          className="mt-6 items-start"
        />
      </Allowed>
      <div className="mt-6">
        {/* The rows render on each request; the fallback is in the static shell. */}
        <Suspense
          fallback={
            <p className="text-sm text-muted-foreground">Loading the inbox…</p>
          }
        >
          <InboxTable />
        </Suspense>
      </div>

      <section aria-labelledby="outbox" className="mt-10">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 id="outbox" className="text-xl font-semibold tracking-tight">
              Outbox
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              What the workflows and the morning reminders would send.
            </p>
          </div>
          <Allowed role="agent">
            <RunRemindersButton />
          </Allowed>
        </div>
        <div className="mt-4">
          <Suspense
            fallback={
              <p className="text-sm text-muted-foreground">
                Loading the outbox…
              </p>
            }
          >
            <Outbox />
          </Suspense>
        </div>
      </section>
    </>
  );
}
