import { MemoryList } from "@/app/settings/_components/memory-list";
import { listMemories } from "@/lib/memory";
import { memoryOwner } from "@/lib/memory-owner";

/** Reads who is asking and lists what WorkBot keeps about them. */
export async function Memories() {
  const owner = await memoryOwner();
  const memories = owner ? await listMemories(owner) : [];
  return <MemoryList memories={memories} />;
}
