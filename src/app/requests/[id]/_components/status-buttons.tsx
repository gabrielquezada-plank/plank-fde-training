import { PendingButton } from "@/components/pending-button";
import { setStatus } from "@/lib/request-actions";
import { STATUS_LABELS, STATUSES, type WorkRequest } from "@/lib/request-model";

/**
 * One button for each status other than the current one. They share one form,
 * and each button's formAction has the request id and its own status bound.
 * While the form runs, every button is disabled and says "Moving…".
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
        <PendingButton
          key={s}
          formAction={setStatus.bind(null, id, s)}
          label={STATUS_LABELS[s]}
          busyLabel="Moving…"
        />
      ))}
    </form>
  );
}
