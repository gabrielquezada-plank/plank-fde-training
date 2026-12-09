import type {
  Completion,
  Message,
  Model,
  Provider,
  StreamEvents,
  Usage,
} from "@/lib/providers";

/** Settings applied to every call in the session. */
export type SessionSettings = Pick<
  Completion,
  "effort" | "temperature" | "maxTokens" | "tools"
>;

/**
 * One answered turn: which model answered, what it used, and that model's
 * price from the provider's model list, if it has one.
 */
export type Turn = { model: string; usage: Usage; price?: Model["price"] };

export type Cost = {
  inputTokens: number;
  outputTokens: number;
  /** Dollars for the turns whose model has a published price. */
  dollars: number;
  /** Models that answered a turn but have no published price. */
  unpriced: string[];
};

/**
 * A conversation with one provider and model at a time. It keeps the message
 * history, so each turn sees the whole conversation, and the usage of every
 * turn, so the cost can be priced by the model that answered it.
 */
export class Session {
  readonly history: Message[] = [];
  readonly turns: Turn[] = [];

  constructor(
    public provider: Provider,
    public model: string,
    public system: string,
    public settings: SessionSettings = {},
  ) {}

  /**
   * Streams one reply and keeps both messages. A turn that fails throws and
   * leaves the history as it was.
   */
  async send(text: string, events: StreamEvents): Promise<string> {
    const user: Message = { role: "user", content: text };
    let reply = "";
    const usage = await this.provider.stream(
      {
        model: this.model,
        system: this.system,
        messages: [...this.history, user],
        ...this.settings,
      },
      {
        text: (delta) => {
          reply += delta;
          events.text(delta);
        },
        tool: events.tool,
      },
    );
    this.history.push(user, { role: "assistant", content: reply });
    this.record(this.model, usage);
    return reply;
  }

  /** Switches the provider and model; the conversation carries on. */
  use(provider: Provider, model: string): void {
    this.provider = provider;
    this.model = model;
  }

  /**
   * Counts the usage of a call made on the session's behalf, priced by the
   * model list of the provider that answered it.
   */
  record(
    model: string,
    usage: Usage,
    provider: Provider = this.provider,
  ): void {
    const price = provider.models.find((m) => m.id === model)?.price;
    this.turns.push({ model, usage, price });
  }

  /** Adds up tokens and dollars, pricing each turn by its own model. */
  cost(): Cost {
    const cost: Cost = {
      inputTokens: 0,
      outputTokens: 0,
      dollars: 0,
      unpriced: [],
    };
    for (const turn of this.turns) {
      cost.inputTokens += turn.usage.inputTokens;
      cost.outputTokens += turn.usage.outputTokens;
      const { price } = turn;
      if (price) {
        cost.dollars +=
          (turn.usage.inputTokens * price.input +
            turn.usage.outputTokens * price.output) /
          1_000_000;
      } else if (!cost.unpriced.includes(turn.model)) {
        cost.unpriced.push(turn.model);
      }
    }
    return cost;
  }
}
