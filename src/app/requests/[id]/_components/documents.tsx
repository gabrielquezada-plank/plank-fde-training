import { Badge } from "@/components/ui/badge";
import type { Contract, Kind } from "@/lib/document-model";
import type { StoredDocument } from "@/lib/documents";
import type { Path } from "@/lib/extract";

// UTC so the server renders the same text wherever it runs.
const read = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

export const KIND_LABELS: Record<Kind, string> = {
  invoice: "Invoice",
  email: "Email",
  letter: "Letter or form",
  job: "Job posting",
  contract: "Contract",
};

const PATH_LABELS: Record<Path, string> = {
  text: "read from its text",
  file: "read from the file itself",
};

/** "unitPrice" → "Unit price". */
const label = (field: string) => {
  const words = field.replace(/([A-Z])/g, " $1").toLowerCase();
  return words[0].toUpperCase() + words.slice(1);
};

const plain = (value: unknown): string => {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "number") return value.toLocaleString("en-US");
  if (typeof value === "object") {
    return (
      Object.values(value as Record<string, unknown>)
        .filter((v) => v !== null && v !== undefined && v !== "")
        .map(plain)
        .join(" · ") || "—"
    );
  }
  return String(value);
};

/** A field's value: a list one item per line, anything else on one line. */
function Value({ value }: { value: unknown }) {
  if (Array.isArray(value)) {
    if (value.length === 0) return <span>—</span>;
    return (
      <ul className="flex flex-col gap-1">
        {value.map((item, index) => (
          <li key={index}>{plain(item)}</li>
        ))}
      </ul>
    );
  }
  return <span>{plain(value)}</span>;
}

/** A contract's changes: inserted text underlined, deleted text struck through. */
function Changes({ changes }: { changes: Contract["changes"] }) {
  if (changes.length === 0) return <span>—</span>;
  return (
    <ul className="flex flex-col gap-1">
      {changes.map(({ type, text }, index) => (
        <li key={index}>
          <span className="sr-only">{type}: </span>
          {type === "inserted" ? (
            <ins className="text-emerald-700 underline dark:text-emerald-300">
              {text}
            </ins>
          ) : (
            <del className="text-red-700 line-through dark:text-red-300">
              {text}
            </del>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * A document's record field by field, as WorkBot read it, with a Check badge
 * on each field whose confidence fell under the threshold, for a person to
 * check against the document.
 */
export function DocumentFields({ document }: { document: StoredDocument }) {
  return (
    <dl className="grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-6 gap-y-3 text-sm">
      {Object.entries(document.data).map(([field, value]) => {
        const check = document.review.includes(field);
        const score = document.confidence[field];
        const confidence =
          score === undefined
            ? "WorkBot didn't score this field"
            : `WorkBot's confidence: ${score.toFixed(2)}`;
        return (
          <div key={field} className="contents">
            <dt className="text-muted-foreground">{label(field)}</dt>
            <dd className="flex flex-wrap items-start gap-2 break-words">
              {document.type === "contract" && field === "changes" ? (
                <Changes changes={value as Contract["changes"]} />
              ) : (
                <Value value={value} />
              )}
              {check && (
                <Badge
                  variant="outline"
                  className="border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"
                  title={confidence}
                >
                  Check
                  <span className="sr-only">{confidence}</span>
                </Badge>
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

/**
 * The request's Documents section: each document that filed it, with its
 * kind, name, when it was read and its fields. Shown only when there is one.
 */
export function Documents({ documents }: { documents: StoredDocument[] }) {
  if (documents.length === 0) return null;
  return (
    <section aria-labelledby="documents" className="mt-12 border-t pt-8">
      <h2 id="documents" className="text-xl font-semibold">
        Documents
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        What WorkBot read. Fields marked Check are ones it wasn&apos;t sure of.
      </p>
      <ul className="mt-6 flex max-w-prose flex-col gap-6">
        {documents.map((document) => (
          <li
            key={document.id}
            className="flex flex-col gap-4 rounded-xl border p-6"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary">{KIND_LABELS[document.type]}</Badge>
                <h3 className="font-medium break-all">{document.name}</h3>
              </div>
              <p className="text-xs text-muted-foreground">
                {document.path ? PATH_LABELS[document.path] : "read"}{" "}
                <time dateTime={document.createdAt}>
                  {read.format(new Date(document.createdAt))} UTC
                </time>
                {document.review.length
                  ? ` · ${document.review.length} to check`
                  : ""}
              </p>
            </div>
            <DocumentFields document={document} />
          </li>
        ))}
      </ul>
    </section>
  );
}
