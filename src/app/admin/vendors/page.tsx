// Generated from content/entities/vendor.json by pnpm generate. Don't edit.

import type { Metadata } from "next";
import { Suspense } from "react";

import { EntityForm } from "@/components/entity-form";
import { Allowed } from "@/components/signed-in";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requireUser } from "@/lib/auth";
import { listVendors } from "@/lib/entities/vendor";
import { addVendor } from "@/lib/entities/vendor-actions";
import type { Field } from "@/lib/entity-model";

const FIELDS: Field[] = [
  { name: "name", label: "Name", required: true, type: "text", max: 120 },
  { name: "contact_email", label: "Contact email", type: "text", max: 200 },
  { name: "phone", label: "Phone", type: "text", max: 40 },
  {
    name: "category",
    label: "Category",
    type: "choice",
    options: ["supplies", "services", "freight"],
    default: "supplies",
  },
  {
    name: "payment_terms_days",
    label: "Payment terms (days)",
    type: "number",
    default: 30,
  },
  { name: "notes", label: "Notes", type: "text", max: 2000, multiline: true },
];

export const metadata: Metadata = {
  title: "Vendors · Admin",
  description: "The vendors, the newest first, and a form to add one.",
};

async function Rows() {
  await requireUser("viewer");
  const rows = await listVendors();
  if (rows.length === 0)
    return <p className="text-sm text-muted-foreground">No vendors yet.</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Contact email</TableHead>
          <TableHead>Phone</TableHead>
          <TableHead>Category</TableHead>
          <TableHead>Payment terms (days)</TableHead>
          <TableHead>Notes</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.id}>
            <TableCell>{row.name ?? "—"}</TableCell>
            <TableCell>{row.contact_email ?? "—"}</TableCell>
            <TableCell>{row.phone ?? "—"}</TableCell>
            <TableCell>{row.category ?? "—"}</TableCell>
            <TableCell>{row.payment_terms_days ?? "—"}</TableCell>
            <TableCell>{row.notes ?? "—"}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export default function VendorsPage() {
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Vendors</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        The vendors, the newest first, and a form to add one.
      </p>
      <div className="mt-6">
        <Suspense
          fallback={
            <p className="text-sm text-muted-foreground">
              Loading the vendors…
            </p>
          }
        >
          <Rows />
        </Suspense>
      </div>
      <Allowed role="agent">
        <h2 className="mt-10 text-xl font-semibold">Add a vendor</h2>
        <div className="mt-4">
          <EntityForm
            fields={FIELDS}
            action={addVendor}
            submitLabel="Add the vendor"
          />
        </div>
      </Allowed>
    </>
  );
}
