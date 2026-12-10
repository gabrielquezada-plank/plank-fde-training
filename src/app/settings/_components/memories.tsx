import { MemoryList } from "@/app/settings/_components/memory-list";
import { listMemories } from "@/lib/memory";
import { visitorId } from "@/lib/visitor";

/** Reads who is asking and lists what WorkBot keeps about them. */
export async function Memories() {
  const visitor = await visitorId();
  const memories = visitor ? await listMemories(visitor) : [];
  return <MemoryList memories={memories} />;
}
