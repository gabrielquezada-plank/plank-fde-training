import { DeleteRequestButton } from "@/app/admin/requests/_components/delete-request-button";
import { RequestTable } from "@/components/request-table";
import { listRequests } from "@/lib/requests";
import { requireUser } from "@/lib/auth";
import { permits } from "@/lib/roles";

/** Every request, newest first, with a Delete button for an admin. */
export async function AdminRequests() {
  const { role } = await requireUser("viewer");
  const requests = await listRequests();
  if (requests.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">No requests to manage.</p>
    );
  }
  return (
    <RequestTable
      requests={requests}
      actions={
        permits(role, "admin")
          ? (request) => (
              <DeleteRequestButton id={request.id} title={request.title} />
            )
          : undefined
      }
    />
  );
}
