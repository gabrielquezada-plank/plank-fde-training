import Link from "next/link";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { Policy } from "@/lib/policies";

/** Every policy with its owning team and last update, each linking to its page. */
export function PolicyTable({ policies }: { policies: Policy[] }) {
  if (policies.length === 0) {
    return (
      <p className="rounded-xl border border-dashed px-6 py-10 text-center text-sm text-muted-foreground">
        No policies yet.
      </p>
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Policy</TableHead>
          <TableHead className="w-60">Owner</TableHead>
          <TableHead className="w-60">Updated</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {policies.map((policy) => (
          <TableRow key={policy.slug}>
            <TableCell>
              <Link
                href={`/policies/${policy.slug}`}
                className="font-medium underline-offset-4 hover:underline"
              >
                {policy.title}
              </Link>
            </TableCell>
            <TableCell>{policy.owner}</TableCell>
            <TableCell className="text-muted-foreground">
              <time dateTime={policy.updated}>{policy.updated}</time>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
