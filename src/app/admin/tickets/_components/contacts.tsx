import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { listContacts } from "@/lib/tickets";
import { requireUser } from "@/lib/auth";

const head = "px-3";

/** The contacts in one shape, each with what the rules changed on it. */
export async function Contacts() {
  await requireUser("viewer");
  const contacts = await listContacts();
  if (contacts.length === 0)
    return <p className="text-sm text-muted-foreground">No contacts yet.</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className={head}>Contact</TableHead>
          <TableHead className={head}>Company</TableHead>
          <TableHead className={head}>Email and phone</TableHead>
          <TableHead className={head}>Rules</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {contacts.map((contact) => (
          <TableRow key={contact.id}>
            <TableCell className={head}>
              <span className="font-medium">{contact.name ?? "—"}</span>
              <span className="block text-xs text-muted-foreground">
                from {contact.source === "github" ? "tickets" : "documents"}
              </span>
            </TableCell>
            <TableCell className={`${head} whitespace-normal`}>
              {contact.company ?? "—"}
            </TableCell>
            <TableCell className={head}>
              {contact.email ?? "—"}
              <span className="block">{contact.phone ?? "—"}</span>
            </TableCell>
            <TableCell className={`${head} whitespace-normal`}>
              {contact.applied.length === 0 ? (
                "—"
              ) : (
                <ul className="space-y-1">
                  {contact.applied.map((change) => (
                    <li key={`${change.rule}-${change.field}`}>
                      {change.rule}
                      <span className="block text-xs text-muted-foreground">
                        {change.field}: {String(change.from ?? "empty")} →{" "}
                        {String(change.to)}
                      </span>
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
