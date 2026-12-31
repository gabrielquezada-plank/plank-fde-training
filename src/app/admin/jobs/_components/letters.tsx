import { SendBack } from "@/app/admin/jobs/_components/send-back";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requireUser } from "@/lib/auth";
import {
  countLetters,
  type Letter,
  listLetters,
  SOURCES,
} from "@/lib/dead-letters";

// UTC so the server renders the same text wherever it runs.
export const time = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

/** Only admins: an error can say something about a customer. */
export async function Letters() {
  await requireUser("admin");
  const [letters, counts] = await Promise.all([listLetters(), countLetters()]);
  return <LetterTable letters={letters} counts={counts} />;
}

export function LetterTable({
  letters,
  counts,
}: {
  letters: Letter[];
  counts: Awaited<ReturnType<typeof countLetters>>;
}) {
  if (letters.length === 0) {
    return <p className="text-sm text-muted-foreground">Nothing gave up.</p>;
  }
  return (
    <div className="grid gap-6">
      {counts.length > 0 && (
        <ul
          aria-label="Waiting, by source and owner"
          className="flex flex-wrap gap-2 text-sm"
        >
          {counts.map(({ source, owner, count }) => (
            <li
              key={`${source} ${owner}`}
              className="rounded-lg border px-3 py-1.5"
            >
              <span className="font-semibold tabular-nums">{count}</span>{" "}
              {SOURCES[source].label}
              <span className="text-muted-foreground"> · {owner}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="px-3">Source</TableHead>
              <TableHead className="px-3">Owner</TableHead>
              <TableHead className="px-3">Error</TableHead>
              <TableHead className="px-3">When (UTC)</TableHead>
              <TableHead className="px-3 text-right">Run again</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {letters.map((letter) => (
              <TableRow key={letter.id} className="align-top">
                <TableCell className="px-3 py-2.5 font-medium">
                  {SOURCES[letter.source].label}
                </TableCell>
                <TableCell className="px-3 py-2.5">{letter.owner}</TableCell>
                <TableCell className="max-w-xs px-3 py-2.5 break-words whitespace-normal">
                  {letter.error}
                </TableCell>
                <TableCell className="px-3 py-2.5 text-muted-foreground tabular-nums">
                  {time.format(letter.createdAt)}
                </TableCell>
                <TableCell className="max-w-44 px-3 py-2.5 text-right whitespace-normal">
                  {letter.sentAt ? (
                    <span className="text-muted-foreground">
                      Sent back {time.format(letter.sentAt)}
                      {letter.sentBy && ` by ${letter.sentBy}`}
                    </span>
                  ) : letter.blocked ? (
                    <span className="text-muted-foreground">
                      {letter.blocked}
                    </span>
                  ) : (
                    <SendBack
                      id={letter.id}
                      label={`${SOURCES[letter.source].label}, ${letter.owner}`}
                    />
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
