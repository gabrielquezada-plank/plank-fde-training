import { AddUserForm, NewKeyButton } from "@/app/admin/users/_components/forms";
import {
  RevokeButton,
  RevokeConnectionButton,
} from "@/app/admin/users/_components/revoke-button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { listUsers, requireUser } from "@/lib/auth";
import { connections } from "@/lib/credentials";

// UTC so the server renders the same text wherever it runs.
const used = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

const day = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeZone: "UTC",
});

/** Everyone with their live keys, and the form that adds someone. */
export async function Users() {
  await requireUser("admin");
  const [users, github] = await Promise.all([
    listUsers(),
    connections("github"),
  ]);
  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Role</TableHead>
            <TableHead>Keys</TableHead>
            <TableHead>Connections</TableHead>
            <TableHead className="text-right">New key</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {users.map((user) => (
            <TableRow key={user.id} className="align-top">
              <TableCell>
                <span className="font-medium">{user.name}</span>
                <span className="block text-xs text-muted-foreground">
                  {user.kind}
                </span>
              </TableCell>
              <TableCell>
                <Badge
                  variant={user.role === "admin" ? "default" : "secondary"}
                >
                  {user.role}
                </Badge>
              </TableCell>
              <TableCell>
                {user.keys.length === 0 && (
                  <span className="text-muted-foreground">No live key</span>
                )}
                <ul className="flex flex-col gap-2">
                  {user.keys.map((key) => (
                    <li key={key.id} className="flex items-center gap-3">
                      <span>
                        <span className="font-mono text-xs">…{key.last4}</span>
                        <span className="block text-xs text-muted-foreground">
                          {key.usedAt
                            ? `used ${used.format(key.usedAt)} UTC`
                            : "never used"}
                        </span>
                      </span>
                      <RevokeButton
                        id={key.id}
                        name={user.name}
                        last4={key.last4}
                      />
                    </li>
                  ))}
                </ul>
              </TableCell>
              <TableCell>
                {github.has(user.id) ? (
                  <span className="flex items-center gap-3">
                    <span>
                      GitHub
                      <span className="block text-xs text-muted-foreground">
                        since {day.format(github.get(user.id))}
                      </span>
                    </span>
                    <RevokeConnectionButton userId={user.id} name={user.name} />
                  </span>
                ) : (
                  <span className="text-muted-foreground">None</span>
                )}
              </TableCell>
              <TableCell className="text-right">
                <NewKeyButton userId={user.id} name={user.name} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <h2 className="mt-10 text-xl font-semibold">Add a person or a service</h2>
      <div className="mt-4">
        <AddUserForm />
      </div>
    </>
  );
}
