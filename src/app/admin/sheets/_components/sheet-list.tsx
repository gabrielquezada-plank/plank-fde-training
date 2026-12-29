import { SheetQuestion } from "@/app/admin/sheets/_components/sheet-question";
import { Badge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth";
import {
  listSheets,
  reconciles,
  type StoredSheet,
  type Total,
} from "@/lib/sheets";

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const uploaded = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

function TotalLine({ total }: { total: Total }) {
  const { column, stated, sum } = total;
  const ok = reconciles(total);
  return (
    <li className="flex flex-wrap items-center gap-2">
      <Badge variant={ok ? "secondary" : "destructive"}>
        {ok ? "Reconciles" : stated === null ? "No result" : "Off"}
      </Badge>
      <code>{column}</code>
      <span className="tabular-nums">
        {stated === null
          ? `The totals row's formula has no saved result. The rows add up to ${number.format(sum)}.`
          : ok
            ? number.format(stated)
            : `The totals row says ${number.format(stated)} and the rows add up to ${number.format(sum)}, a difference of ${number.format(Math.abs(stated - sum))}.`}
      </span>
    </li>
  );
}

/** One sheet: its size, its columns with their types, and its totals. */
export function SheetCard({ sheet }: { sheet: StoredSheet }) {
  const unread = sheet.columns.filter((column) => column.unread > 0);
  return (
    <article className="flex flex-col gap-4 rounded-xl border p-6 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-medium break-all">{sheet.name}</h2>
        <p className="text-xs text-muted-foreground">
          {number.format(sheet.rowCount)}{" "}
          {sheet.rowCount === 1 ? "row" : "rows"} · {sheet.columns.length}{" "}
          {sheet.columns.length === 1 ? "column" : "columns"} · uploaded{" "}
          <time dateTime={sheet.createdAt.toISOString()}>
            {uploaded.format(sheet.createdAt)} UTC
          </time>
        </p>
      </div>
      <ul aria-label="Columns" className="flex flex-wrap gap-2">
        {sheet.columns.map(({ name, header, type }) => (
          <li
            key={name}
            title={header || "No header"}
            className="flex items-baseline gap-2 rounded-md border px-2 py-1"
          >
            <code>{name}</code>
            <span className="text-xs text-muted-foreground">{type}</span>
          </li>
        ))}
      </ul>
      {unread.length > 0 && (
        <p>
          Read as empty, because the file holds an error or a formula with no
          saved result:{" "}
          {unread
            .map(({ name, unread }) => `${number.format(unread)} in ${name}`)
            .join(", ")}
          .
        </p>
      )}
      {sheet.totals?.length ? (
        <ul aria-label="Totals" className="flex flex-col gap-2">
          {sheet.totals.map((total) => (
            <TotalLine key={total.column} total={total} />
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">No totals row to check.</p>
      )}
      <SheetQuestion id={sheet.id} />
    </article>
  );
}

/** The latest sheets, newest first. */
export async function SheetList() {
  await requireUser("viewer");
  const sheets = await listSheets();
  if (sheets.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">No sheets uploaded yet.</p>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {sheets.map((sheet) => (
        <SheetCard key={sheet.id} sheet={sheet} />
      ))}
    </div>
  );
}
