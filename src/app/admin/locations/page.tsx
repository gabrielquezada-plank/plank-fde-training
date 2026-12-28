// Generated from content/entities/location.json by pnpm generate. Don't edit.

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
import { listLocations } from "@/lib/entities/location";
import { addLocation } from "@/lib/entities/location-actions";
import type { Field } from "@/lib/entity-model";

const FIELDS: Field[] = [
  { name: "name", label: "Name", required: true, type: "text", max: 120 },
  { name: "city", label: "City", required: true, type: "text", max: 80 },
  {
    name: "kind",
    label: "Kind",
    type: "choice",
    options: ["warehouse", "store", "office"],
    default: "warehouse",
  },
  { name: "dock_doors", label: "Dock doors", type: "number" },
  { name: "notes", label: "Notes", type: "text", max: 2000, multiline: true },
];

export const metadata: Metadata = {
  title: "Locations · Admin",
  description: "The locations, the newest first, and a form to add one.",
};

async function Rows() {
  await requireUser("viewer");
  const rows = await listLocations();
  if (rows.length === 0)
    return <p className="text-sm text-muted-foreground">No locations yet.</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>City</TableHead>
          <TableHead>Kind</TableHead>
          <TableHead>Dock doors</TableHead>
          <TableHead>Notes</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.id}>
            <TableCell>{row.name ?? "—"}</TableCell>
            <TableCell>{row.city ?? "—"}</TableCell>
            <TableCell>{row.kind ?? "—"}</TableCell>
            <TableCell>{row.dock_doors ?? "—"}</TableCell>
            <TableCell>{row.notes ?? "—"}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export default function LocationsPage() {
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Locations</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        The locations, the newest first, and a form to add one.
      </p>
      <div className="mt-6">
        <Suspense
          fallback={
            <p className="text-sm text-muted-foreground">
              Loading the locations…
            </p>
          }
        >
          <Rows />
        </Suspense>
      </div>
      <Allowed role="agent">
        <h2 className="mt-10 text-xl font-semibold">Add a location</h2>
        <div className="mt-4">
          <EntityForm
            fields={FIELDS}
            action={addLocation}
            submitLabel="Add the location"
          />
        </div>
      </Allowed>
    </>
  );
}
