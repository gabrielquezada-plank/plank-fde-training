import { DeleteRequestButton } from "@/app/admin/requests/_components/delete-request-button";
import { RequestTable } from "@/components/request-table";
import { listRequests } from "@/lib/requests";

/** Every request, newest first, each with a Delete button. */
export async function AdminRequests() {
  const requests = await listRequests();
  if (requests.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">No requests to manage.</p>
    );
  }
  return (
    <RequestTable
      requests={requests}
      actions={(request) => (
        <DeleteRequestButton id={request.id} title={request.title} />
      )}
    />
  );
}
