import { XIcon } from "lucide-react";

import { ConfirmButton } from "@/components/confirm-button";
import { PendingButton } from "@/components/pending-button";
import { customer } from "@/lib/customer";
import { MEMORY_KIND_LABELS, MEMORY_KINDS, type Memory } from "@/lib/memory";
import { forgetAllMemories, forgetMemory } from "@/lib/memory-actions";

/**
 * The visitor's memories grouped by kind, each with a Forget button, and one
 * button for all, which asks first. Each button posts to a Server Function,
 * so the change runs on the server, where the visitor is checked.
 */
export function MemoryList({
  memories,
}: {
  memories: Pick<Memory, "id" | "kind" | "text">[];
}) {
  if (memories.length === 0) {
    return (
      <p className="rounded-xl border border-dashed px-6 py-8 text-center text-muted-foreground">
        {customer.assistant} hasn&apos;t kept anything about you yet.
      </p>
    );
  }

  const groups = MEMORY_KINDS.map((kind) => ({
    kind,
    memories: memories.filter((m) => m.kind === kind),
  })).filter((group) => group.memories.length > 0);

  return (
    <div className="grid gap-6">
      {groups.map((group) => (
        <section key={group.kind} className="grid gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            {MEMORY_KIND_LABELS[group.kind]}
          </h3>
          <ul className="divide-y rounded-xl border bg-card">
            {group.memories.map((memory) => (
              <li
                key={memory.id}
                className="flex items-center justify-between gap-4 px-4 py-3"
              >
                <span>{memory.text}</span>
                <form>
                  <PendingButton
                    variant="ghost"
                    size="sm"
                    icon={<XIcon aria-hidden />}
                    label="Forget"
                    busyLabel="Forgetting…"
                    formAction={forgetMemory.bind(null, memory.id)}
                    aria-label={`Forget: ${memory.text}`}
                    className="shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
                  />
                </form>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <div>
        <ConfirmButton
          action={forgetAllMemories}
          title="Forget everything?"
          description={`${customer.assistant} will forget all ${memories.length} things it remembers about you. This can't be undone.`}
          confirmLabel="Forget everything"
          size="default"
        >
          Forget everything
        </ConfirmButton>
      </div>
    </div>
  );
}
