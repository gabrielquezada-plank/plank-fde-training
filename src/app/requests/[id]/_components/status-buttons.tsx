import { Button } from "@/components/ui/button";
import { setStatus } from "@/lib/request-actions";
import { STATUS_LABELS, STATUSES, type WorkRequest } from "@/lib/request-model";

/**
 * One button for each status other than the current one. They share one form,
 * and each button's formAction has the request id and its own status bound.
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
    <form className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-muted-foreground">Move to</span>
      {others.map((s) => (
        <Button
          key={s}
          type="submit"
          formAction={setStatus.bind(null, id, s)}
          variant="outline"
        >
          {STATUS_LABELS[s]}
        </Button>
      ))}
    </form>
  );
}
