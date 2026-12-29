import { inngest } from "@/inngest/client";
import { messageReceived } from "@/inngest/events";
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
    retries: 4,
    triggers: [messageReceived],
    // One step at a time for each sender, so that 2 turns never write to one
    // conversation at once. It doesn't promise the order they arrived in.
    concurrency: { key: "event.data.sender", limit: 1 },
    onFailure: async ({ event, error }) => {
      await giveUp(event.data.event.data.id, error.message);
    },
  },
  async ({ event, step }) => {
    const { id } = event.data;
    const turn = await step.run("turn", () => takeTurn(id));
    if (!turn) return { status: "silent" };
    const reply = await step.run("queue", () => queueTurn(id, turn));
    const status = await step.run("send", () => deliver(reply));
    if (turn.by === "assistant") {
      await step.run("memory", () => learnFrom(id));
    }
    return { status };
  },
);
