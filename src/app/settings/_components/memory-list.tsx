import { Button } from "@/components/ui/button";
import { MEMORY_KIND_LABELS, MEMORY_KINDS, type Memory } from "@/lib/memory";
import { forgetAllMemories, forgetMemory } from "@/lib/memory-actions";

/**
 * The visitor's memories grouped by kind, each with a Forget button, and one
 * button for all. Each button posts to a Server Function, so the change runs
 * on the server, where the visitor is checked.
 */
export function MemoryList({
  memories,
}: {
  memories: Pick<Memory, "id" | "kind" | "text">[];
}) {
  if (memories.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        WorkBot hasn&apos;t kept anything about you yet.
      </p>
    );
  }

  const groups = MEMORY_KINDS.map((kind) => ({
    kind,
    memories: memories.filter((m) => m.kind === kind),
  })).filter((group) => group.memories.length > 0);

  return (
    <div className="grid gap-8">
      {groups.map((group) => (
        <section key={group.kind} className="grid gap-2">
          <h3 className="text-sm text-muted-foreground">
            {MEMORY_KIND_LABELS[group.kind]}
          </h3>
          <ul className="grid gap-1">
            {group.memories.map((memory) => (
              <li
                key={memory.id}
                className="flex items-center justify-between gap-4"
              >
                <span className="text-sm">{memory.text}</span>
                <form>
                  <Button
                    type="submit"
                    variant="ghost"
                    size="sm"
                    formAction={forgetMemory.bind(null, memory.id)}
                    aria-label={`Forget: ${memory.text}`}
                  >
                    Forget
                  </Button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <form>
        <Button type="submit" variant="outline" formAction={forgetAllMemories}>
          Forget everything
        </Button>
      </form>
    </div>
  );
}
