import { SheetIcon } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { SheetList } from "@/app/admin/sheets/_components/sheet-list";
import { FileUpload } from "@/components/file-upload";
import { Allowed } from "@/components/signed-in";
import { settings } from "@/lib/customer";
import { uploadSheet } from "@/lib/sheet-actions";
import { MAX_SHEET_MB } from "@/lib/sheets";

export const metadata: Metadata = {
  title: "Sheets · Admin",
  description:
    "Excel files, read into typed columns with their totals checked.",
};

// A question takes up to 45 seconds, after the sheet is loaded.
export const maxDuration = 60;

export default function AdminSheetsPage() {
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Sheets</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Excel files, read into typed columns. A totals row is taken out of the
        data and checked against it. Each sheet is deleted{" "}
        {settings.retentionDays.sheets} days after its upload.
      </p>
      <Allowed role="agent">
        <FileUpload
          action={uploadSheet}
          name="sheet"
          accept=".xlsx,.xlsm"
          maxMb={MAX_SHEET_MB}
          icon={<SheetIcon aria-hidden />}
          label="Upload a sheet"
          busyLabel="Reading…"
          className="mt-6 items-start"
        />
      </Allowed>
      <div className="mt-6">
        {/* The sheets render on each request; the fallback is in the static shell. */}
        <Suspense
          fallback={
            <p className="text-sm text-muted-foreground">Loading the sheets…</p>
          }
        >
          <SheetList />
        </Suspense>
      </div>
    </>
  );
}
