import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { listContacts } from "@/lib/tickets";

const head = "px-3";

/** The contacts in one shape, each with what the rules changed on it. */
export async function Contacts() {
  const contacts = await listContacts();
  if (contacts.length === 0)
    return <p className="text-sm text-muted-foreground">No contacts yet.</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className={head}>Contact</TableHead>
          <TableHead className={head}>Company</TableHead>
          <TableHead className={head}>Email</TableHead>
          <TableHead className={head}>Phone</TableHead>
          <TableHead className={head}>Seen in</TableHead>
          <TableHead className={head}>Rules</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {contacts.map((contact) => (
          <TableRow key={contact.id}>
            <TableCell className={`${head} font-medium`}>
              {contact.name ?? "—"}
            </TableCell>
            <TableCell className={head}>{contact.company ?? "—"}</TableCell>
            <TableCell className={head}>{contact.email ?? "—"}</TableCell>
            <TableCell className={head}>{contact.phone ?? "—"}</TableCell>
            <TableCell className={head}>
              {contact.source === "github" ? "tickets" : "documents"}
            </TableCell>
            <TableCell className={`${head} whitespace-normal`}>
              {contact.applied.length === 0 ? (
                "—"
              ) : (
                <ul className="space-y-1 text-xs">
                  {contact.applied.map((change) => (
                    <li key={`${change.rule}-${change.field}`}>
                      <span className="font-medium">{change.rule}</span>:{" "}
                      {change.field} {JSON.stringify(change.from)} →{" "}
                      {JSON.stringify(change.to)}
                    </li>
                  ))}
                </ul>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
