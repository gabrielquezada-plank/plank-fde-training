import { inngest } from "@/inngest/client";
import { messageReceived } from "@/inngest/events";
import { failFast } from "@/inngest/fail-fast";
import { keepLetter } from "@/lib/dead-letters";
import { learnFrom, queueTurn, takeTurn } from "@/lib/inbound";
import { deliver, giveUp } from "@/lib/outbound";

/**
 * Answers a message from a phone. A webhook can't wait for a model, so it
 * only starts this. Each step runs again by itself, so a send that failed
 * repeats the send and not the turn. Inngest keeps what a step
 * returns, so none returns what the person or the assistant wrote.
 */
export const channelReply = inngest.createFunction(
  {
    id: "channel-reply",
    retries: 3,
    triggers: [messageReceived],
    // One step at a time for each sender, so that 2 turns never write to one
    // conversation at once, and 20 in all. Messages are answered in order,
    // mostly: one that waits for a retry can let a later one through.
    concurrency: [{ key: "event.data.sender", limit: 1 }, { limit: 20 }],
    onFailure: async (failure) => {
      const { id, sender } = failure.event.data.event.data;
      await keepLetter("channel-reply", failure, sender);
      await giveUp(id, failure.error.message);
    },
  },
  async ({ event, step }) => {
    const { id } = event.data;
    const turn = await step.run("turn", () => failFast(() => takeTurn(id)));
    if (!turn) return { status: "silent" };
    const reply = await step.run("queue", () => queueTurn(id, turn));
    const status = await step.run("send", () => deliver(reply));
    if (turn.by === "assistant") {
      await step.run("memory", () => learnFrom(id));
    }
    return { status };
  },
);
