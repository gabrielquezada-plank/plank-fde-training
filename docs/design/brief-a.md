# Brief A: automated support for an online store

**The brief.** An online store gets 10,000 support tickets a day and wants 80% of replies
automated, with quality held. Quality means two numbers: a judge's mean score of at least 0.9
for each kind of ticket, and fewer than 1 wrong reply in 100 on audit.

The design reuses WorkBot's patterns and parts, which [the architecture
document](../architecture.md) describes as built. Each part below names the WorkBot component
it comes from, or says that it is new.

## 1. The architecture

### Three loops

Every ticket moves through up to 3 loops, and each loop is a workflow in Inngest:

- **Resolve:** a ticket is classified, its facts are gathered, and the resolver drafts a reply.
  When the draft clears its kind's confidence bar and needs no guarded action, the reply is
  sent automatically.
- **Escalate:** a ticket under the bar, or one that needs a guarded action, goes to a person
  with the draft and the findings attached. The person's decision comes back as an event, and
  the workflow sends the reply or runs the action. This is WorkBot's document approval: the
  inbox, `waitForEvent` and the outbox.
- **Learn:** a sample of the replies is judged. The scores feed the eval set and the
  dashboards, and a person changes prompts and thresholds from them, through prompt versions
  with a traffic split.

```mermaid
flowchart TD
  Email["Email"] --> Intake
  Widget["Chat widget"] --> Intake
  Form["Help form"] --> Intake
  Intake["Intake<br>classify, extract, enrich"] --> Resolver["Resolver agent<br>drafts a reply"]
  Resolver --> Bar{"Above the bar,<br>no guarded action?"}
  Bar -- "yes" --> Send["Send the reply<br>through the help desk"]
  Bar -- "no" --> Queue["Human queue<br>draft and findings"]
  Resolver -- "proposes a refund" --> Actor["Actor agent<br>behind policy rules"]
  Actor -- "over the limit" --> Queue
  Queue -- "decision event" --> Send
  Send --> Judge["Judge<br>on sampled replies"]
  Judge --> Evals["Eval set<br>and dashboards"]
  Evals -.-> Changes["Prompt and<br>threshold changes"]
  Changes -.-> Resolver
```

### The agents

| Agent        | Model                                         | Tools                                                                                                    | Limits                                                                      |
| ------------ | --------------------------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| **Triage**   | Haiku                                         | none: one structured call that gives the kind, the order number, the urgency and the customer's language | one call, 10 s                                                              |
| **Resolver** | Haiku for common kinds, Sonnet for complaints | knowledge tools (`find`, `ls`, `cat`, `grep`); new read-only `get_order` and `search_catalog` tools      | 6 steps, $0.05 a ticket, 60 s; a confidence bar for each kind, 0.9 to start |
| **Actor**    | Haiku                                         | new `propose_refund`, `resend_order` and `cancel_order`, each checked by the policy engine               | 3 steps; refunds over $200 need a person                                    |
| **Judge**    | Sonnet                                        | none: one structured score against written criteria                                                      | one call; 10% of replies                                                    |

**Where each comes from:**

- **Triage** is WorkBot's intake (`lib/intake.ts`) and its classify and extract
  (`lib/extract.ts`), with a ticket schema in place of a document schema.
- **The resolver** is the chat's tool loop with the knowledge tools (`lib/knowledge-tools.ts`).
  It stops on the step limit, the budget or the timeout, as WorkBot's agents do
  (`lib/agent.ts`).
- **The judge** is the golden-set judge (`lib/eval.ts`).
- **The actor** is new: a second agent with its own tools.

**Actions behind policy.** The resolver has no tool that changes an order, so nothing in its
prompt, or in a customer's message, can refund one. When a reply needs an action, the resolver
hands the actor the ticket and its findings. The actor proposes an action, and code checks it
against the store's rules before anything moves:

- the order exists and belongs to the customer
- the item is within the refund window
- the amount is at most what was paid
- the customer has not passed a refund count for the month

A refund over $200 waits for a person in the queue, as a doubtful document does in WorkBot.
The model proposes; code decides.

**What lives in code, not in the model.** Models are reliable at classification, extraction,
summarization, search, generation and conversation, but not at precise math, real-time data or
guaranteed correctness. So code holds:

- the refund rules
- the approval over the limit
- the confidence bar for each kind, below which a reply goes to a person instead of the
  customer
- the reply's arithmetic, such as totals and dates, which the tools compute and the model
  only quotes

### The data

- **The help desk keeps the conversation:** every message, both ways, as today. The human
  agents' history stays where they already work.
- **Postgres keeps the tickets' state:** kind, confidence, the draft, the findings and the
  decision, for 90 days. It also keeps the knowledge base with pgvector, the traces, the eval
  set and the audits. This is WorkBot's one-database choice, at a size it still fits.
- **The store's own systems keep orders and the catalog.** The tools read them at the moment
  they're needed and never copy them, so a reply never quotes a stale price or status.
- **Personal data:** names, emails and addresses stay in the help desk and the store. Postgres
  holds ticket and order ids. Drafts are kept 90 days for audits, then deleted. Traces hold no
  text, as in WorkBot.

### The technology

| Need                 | Choice                                                  | Reason                                                                                                                |
| -------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Channel              | The store's help desk, through its API                  | the human agents' history and habits are there, and a rollout can be paused there for each kind of ticket             |
| App and API          | Next.js on Vercel, as WorkBot                           | one codebase for the connector's webhook, the queue's pages and the dashboards                                        |
| Workflows and queue  | Inngest, with `concurrency` and `throttle`              | 10,000 tickets a day need a limit on parallel runs and on model calls a minute; waits for a person need durable steps |
| Models               | Anthropic: Haiku first, Sonnet where named              | Haiku answers in seconds and costs a twentieth of Sonnet per token                                                    |
| Data                 | Postgres with pgvector                                  | as WorkBot                                                                                                            |
| Evals and dashboards | WorkBot's golden set, judge, traces and prompt versions | already built and measured                                                                                            |

**New parts to build:** the help desk connector (a webhook in, replies out), the order and
catalog tools, the actor with its policy engine, and the queue's concurrency settings.

**Cost per ticket**, at the prices in `lib/providers.ts`:

| Ticket          | Calls    | Tokens per call, in and out | Cost                                              |
| --------------- | -------- | --------------------------- | ------------------------------------------------- |
| Common (80%)    | 3 Haiku  | 2,000 and 300               | 3 × (2,000 × $0.10 + 300 × $0.50) / 1M = $0.00105 |
| Complaint (20%) | 4 Sonnet | 3,000 and 500               | 4 × (3,000 × $2 + 500 × $10) / 1M = $0.044        |
| Average         |          |                             | 0.8 × $0.00105 + 0.2 × $0.044 = about $0.0096     |

That's about $96 a day for 10,000 tickets. The cache lowers it: the system prompt and tool
definitions are the same on every call, and a cached read costs a tenth of the input price. The
judge's 10% sample, retries and cache writes come on top.

### The decision framework

| Criterion             | What it says here                             | The shape it decided                                                                             |
| --------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| **Task**              | Tickets are short, with one question each     | one resolver with tools, not specialists                                                         |
| **Latency**           | An automatic reply should take about a minute | Haiku first; Sonnet only for complaints                                                          |
| **Cost**              | 10,000 tickets a day, about $96               | the small model by default, sampling for the judge, a cached prompt                              |
| **Human involvement** | 1 wrong reply in 100 is the ceiling           | a confidence bar per kind, a person for refunds over $200, and a pause per kind in the help desk |

The team is 2 engineers, so the design keeps few moving parts: one database, one workflow
engine, and agents WorkBot already runs.

### Build or buy

Martin Fowler's rule is to buy what is a utility and build what sets the business apart.

- **Keep the help desk:** a utility the human agents already use.
- **Buy the workflow engine and the models:** utilities. Inngest and Anthropic run them better
  than 2 engineers could.
- **Build the data and the evals:** strategic. The ticket kinds, the bars, the golden set and
  the audits are what make the replies right for this store, and no vendor has them.

### Tradeoffs

- **One resolver over specialists**, because a ticket asks one thing, at the price of a
  toolset that must stay small.
- **The small model first over a large one**, because most tickets are routine and a reply
  should come in about a minute, at the price of escalating more complaints.
- **Code over the model for policy**, because a refund must never depend on a prompt, at the
  price of writing and keeping the rules by hand.
- **Keeping the help desk over building a channel**, because the agents' history and habits
  are there, at the price of its API's limits and a connector to maintain.
- **Sampling replies for the judge over judging all of them**, because 10% gives a stable mean
  for each kind at a tenth of the cost, at the price of finding a bad reply later.
- **A queue over calling the model directly**, because a spike of tickets must not hit the
  model's rate limit, at the price of a few seconds' wait at peak.
