import { Button } from "@/components/ui/button";
import { changeRequestStatus } from "@/lib/request-actions";
import { STATUS_LABELS, STATUSES, type WorkRequest } from "@/lib/requests";

/**
 * One button for each status other than the current one. They share a form
 * whose action has the request id bound; the clicked button sends its status.
 */
export function StatusButtons({
  id,
  status,
}: {
  id: WorkRequest["id"];
  status: WorkRequest["status"];
}) {
  const others = STATUSES.filter((s) => s !== status);

  return (
    <form
      action={changeRequestStatus.bind(null, id)}
      className="flex flex-wrap items-center gap-2"
    >
      <span className="text-sm text-muted-foreground">Move to</span>
      {others.map((s) => (
        <Button key={s} type="submit" name="status" value={s} variant="outline">
          {STATUS_LABELS[s]}
        </Button>
      ))}
    </form>
  );
}
